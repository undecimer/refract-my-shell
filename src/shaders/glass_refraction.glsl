uniform float u_width;
uniform float u_height;
uniform float u_fbo_w;
uniform float u_fbo_h;
uniform float u_actor_x;
uniform float u_actor_y;
uniform float u_radius;
uniform float u_bezel;
uniform float u_strength;
uniform float u_rim_width;
uniform float u_specular;
uniform float u_chromatic;
uniform float u_tex_scale_x;
uniform float u_tex_scale_y;
uniform float u_tex_max_x;
uniform float u_tex_max_y;

float rms_rounded_box_sdf(vec2 p, vec2 half_size, float r) {
    vec2 q = abs(p) - half_size + vec2(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec2 rms_rounded_box_normal(vec2 p, vec2 half_size, float r) {
    vec2 q = abs(p) - half_size + vec2(r);
    vec2 s = sign(p);
    if (max(q.x, q.y) > 0.0) {
        vec2 corner = max(q, vec2(0.0));
        float len = length(corner);
        return len > 0.0001 ? s * (corner / len) : vec2(0.0, -1.0);
    }
    return q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);
}

vec4 rms_sample(vec2 logical_uv) {
    vec2 uv = clamp(logical_uv * vec2(u_tex_scale_x, u_tex_scale_y),
                    vec2(0.0), vec2(u_tex_max_x, u_tex_max_y));
    return texture2D(cogl_sampler0, uv);
}

void main() {
    vec2 fbo_size = max(vec2(u_fbo_w, u_fbo_h), vec2(1.0));
    vec2 size = max(vec2(u_width, u_height), vec2(1.0));
    vec2 logical_uv = cogl_tex_coord_in[0].st;
    vec2 fbo_px = logical_uv * fbo_size;
    vec2 px = fbo_px - vec2(u_actor_x, u_actor_y);
    vec2 half_size = size * 0.5;
    vec2 centered = px - half_size;

    float r = clamp(u_radius, 0.0, min(half_size.x, half_size.y));
    float sdf = rms_rounded_box_sdf(centered, half_size, r);
    float dist_in = -sdf;

    // Outside the rounded silhouette, pass through untouched (preserves outer shadows).
    if (dist_in <= 0.0) {
        cogl_color_out = rms_sample(logical_uv);
        return;
    }

    // Interior early-exit fast path: ~80% of pixels skip normal, pow, exp, and chroma ALU.
    float bezel = clamp(u_bezel, 1.0, min(half_size.x, half_size.y));
    float rim_w = max(u_rim_width, 0.25);
    float active_band = max(bezel, 0.65 + rim_w * 3.0);
    if (dist_in > active_band) {
        cogl_color_out = rms_sample(logical_uv);
        return;
    }

    float edge_t = clamp(1.0 - dist_in / bezel, 0.0, 1.0);

    // Smooth optical bend restricted tightly near the perimeter so inner text stays sharp.
    float bend_curve = pow(edge_t, 2.6);
    vec2 normal = rms_rounded_box_normal(centered, half_size, r);
    vec2 disp_px = -normal * bend_curve * u_strength * min(bezel * 0.35, 6.0);
    vec2 refr_uv = logical_uv + disp_px / fbo_size;

    vec4 base;
    if (u_chromatic > 0.001 && edge_t > 0.05) {
        vec2 chroma_uv = (-normal * bend_curve * u_chromatic * 1.4) / fbo_size;
        vec4 s_r = rms_sample(refr_uv + chroma_uv);
        vec4 s_g = rms_sample(refr_uv);
        vec4 s_b = rms_sample(refr_uv - chroma_uv);
        base = vec4(s_r.r, s_g.g, s_b.b, s_g.a);
    } else {
        base = rms_sample(refr_uv);
    }

    // Razor-thin top-biased Fresnel specular edge rim (hairline, never thick/chalky).
    float rim = exp(-pow((dist_in - 0.65) / rim_w, 2.0));
    float top_bias = mix(0.28, 1.0, clamp(-normal.y * 0.5 + 0.5, 0.0, 1.0));
    float side_soften = smoothstep(0.0, 1.0, dist_in + 0.25);
    float spec = rim * top_bias * side_soften * u_specular;

    // Premultiplied alpha composite for specular highlight.
    vec3 out_rgb = base.rgb + vec3(spec) * base.a;
    cogl_color_out = vec4(out_rgb, base.a);
}
