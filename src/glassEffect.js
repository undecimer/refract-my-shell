import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import St from 'gi://St';

let _cachedSnippet = null;
let _shaderLoadFailed = false;
let _reusableBox = null;
let _reusableColor = null;

function getReusableBox() {
    if (!_reusableBox)
        _reusableBox = new Clutter.ActorBox();
    return _reusableBox;
}

function getReusableColor() {
    if (!_reusableColor)
        _reusableColor = new Cogl.Color();
    return _reusableColor;
}

function splitFragmentShader(source) {
    const mainIndex = source.search(/void\s+main\s*(?:\(\s*(?:void)?\s*\))?\s*\{/);
    if (mainIndex < 0)
        throw new Error('Shader missing void main()');
    const braceIndex = source.indexOf('{', mainIndex);
    let depth = 0;
    let endIndex = braceIndex;
    do {
        if (source[endIndex] === '{')
            depth++;
        else if (source[endIndex] === '}')
            depth--;
        endIndex++;
    } while (depth > 0 && endIndex < source.length);

    return {
        declarations: source.slice(0, mainIndex).trim(),
        body: source.slice(braceIndex + 1, endIndex - 1).trim(),
    };
}

function getGlassSnippet() {
    if (_shaderLoadFailed)
        return null;
    if (_cachedSnippet)
        return _cachedSnippet;

    try {
        const shaderPath = GLib.filename_from_uri(
            GLib.uri_resolve_relative(import.meta.url, './shaders/glass_refraction.glsl', GLib.UriFlags.NONE)
        )[0];
        const [ok, bytes] = GLib.file_get_contents(shaderPath);
        if (!ok)
            throw new Error(`Could not read ${shaderPath}`);
        const source = new TextDecoder().decode(bytes);
        const { declarations, body } = splitFragmentShader(source);
        const snippet = Cogl.Snippet.new(
            Cogl.SnippetHook.FRAGMENT,
            `${declarations}\nvoid rms_fragment() {\n${body}\n}`,
            null
        );
        snippet.set_replace('rms_fragment(); cogl_color_out *= cogl_color_in.a;');
        _cachedSnippet = snippet;
        return _cachedSnippet;
    } catch (e) {
        _shaderLoadFailed = true;
        console.warn(`[Refract my Shell] Refraction shader disabled: ${e.message}`);
        return null;
    }
}

const UNIFORM_NAMES = [
    'u_width', 'u_height', 'u_fbo_w', 'u_fbo_h', 'u_actor_x', 'u_actor_y',
    'u_radius', 'u_bezel', 'u_strength', 'u_rim_width', 'u_specular', 'u_chromatic',
    'u_tex_scale_x', 'u_tex_scale_y', 'u_tex_max_x', 'u_tex_max_y',
];

export const GlassRefractionEffect = GObject.registerClass({
    GTypeName: 'RmsGlassRefractionEffect',
}, class GlassRefractionEffect extends Clutter.ShaderEffect {
    _init(params = {}) {
        super._init();
        this._params = {
            radius: 16,
            bezel: 14,
            strength: 0.38,
            rimWidth: 0.55,
            specular: 0.22,
            chromatic: 0.08,
            ...params,
        };
        this._target = null;
        this._failed = false;
        this._cachedRadius = null;
        this._cachedShadowPad = null;
        this._mappedId = 0;
        this._visibleId = 0;
        this._styleChangedId = 0;
        this._watchedActor = null;
        this._themeContext = null;
        this._scaleChangedId = 0;
    }

    updateParams(params) {
        Object.assign(this._params, params);
        this._cachedRadius = null;
        this._cachedShadowPad = null;
        this.queue_repaint();
    }

    _readShadowPadding(actor) {
        if (this._cachedShadowPad !== null)
            return this._cachedShadowPad;

        const findOuterShadow = (widget, depth = 0) => {
            if (!widget || depth > 2)
                return null;
            if (widget instanceof St.Widget) {
                const s = widget.get_theme_node?.()?.get_box_shadow?.();
                if (s && !s.inset)
                    return s;
            }
            if (depth === 2 || typeof widget.get_children !== 'function')
                return null;
            for (const child of widget.get_children()) {
                if (!child?.visible)
                    continue;
                const found = findOuterShadow(child, depth + 1);
                if (found)
                    return found;
            }
            return null;
        };

        const pad = { left: 0, right: 0, top: 0, bottom: 0 };
        try {
            const shadow = findOuterShadow(actor, 0);
            if (shadow) {
                const blur = Math.max(0, shadow.blur || 0);
                const spread = Math.max(0, shadow.spread || 0);
                const xoff = shadow.xoffset || 0;
                const yoff = shadow.yoffset || 0;
                const margin = Math.ceil(blur * 1.5 + spread) + 4;
                pad.left = Math.min(64, Math.max(0, margin - Math.floor(xoff)));
                pad.right = Math.min(64, Math.max(0, margin + Math.ceil(xoff)));
                pad.top = Math.min(64, Math.max(0, margin - Math.floor(yoff)));
                pad.bottom = Math.min(64, Math.max(0, margin + Math.ceil(yoff)));
            }
        } catch (_e) {
            // Fall back to zero padding
        }
        this._cachedShadowPad = pad;
        return pad;
    }

    _readActorRadius(actor, themeScale) {
        if (this._cachedRadius !== null)
            return this._cachedRadius;

        let radius = this._params.radius * themeScale;
        try {
            if (actor instanceof St.Widget) {
                const node = actor.get_theme_node();
                if (node) {
                    const tl = node.get_border_radius(St.Corner.TOPLEFT);
                    const tr = node.get_border_radius(St.Corner.TOPRIGHT);
                    const bl = node.get_border_radius(St.Corner.BOTTOMLEFT);
                    const br = node.get_border_radius(St.Corner.BOTTOMRIGHT);
                    const maxR = Math.max(tl, tr, bl, br);
                    if (maxR > 0)
                        radius = maxR;
                }
            }
        } catch (_e) {
            // Fall back to configured radius
        }
        this._cachedRadius = radius;
        return radius;
    }

    _ensureTarget(context, x, y, width, height, resourceScale) {
        const usedW = Math.max(1, Math.ceil(width * resourceScale));
        const usedH = Math.max(1, Math.ceil(height * resourceScale));

        const current = this._target && this._target.context === context ? this._target : null;
        const needsRealloc = !current
            || usedW > current.texW
            || usedH > current.texH
            || usedW * 2 <= current.texW
            || usedH * 2 <= current.texH;

        if (needsRealloc) {
            const snippet = getGlassSnippet();
            if (!snippet)
                return null;

            const texW = Math.max(1, Math.ceil(usedW * 1.15));
            const texH = Math.max(1, Math.ceil(usedH * 1.15));
            const texture = Cogl.Texture2D.new_with_size(context, texW, texH);
            texture.set_components(Cogl.TextureComponents.RGBA);
            texture.allocate();

            const framebuffer = Cogl.Offscreen.new_with_texture(texture);
            framebuffer.allocate();
            framebuffer.set_modelview_matrix(new Graphene.Matrix().init_identity());

            const pipeline = Cogl.Pipeline.new(context);
            pipeline.set_layer_texture(0, texture);
            pipeline.set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
            pipeline.add_snippet(snippet);

            const locations = {};
            for (const name of UNIFORM_NAMES)
                locations[name] = pipeline.get_uniform_location(name);

            this._target = {
                context, texture, framebuffer, pipeline, locations,
                appliedUniforms: {},
                texW, texH, usedW: 0, usedH: 0,
                logicalX: NaN, logicalY: NaN, logicalW: 0, logicalH: 0,
            };
        }

        const t = this._target;
        const sizeChanged = t.usedW !== usedW || t.usedH !== usedH;
        const boxChanged = sizeChanged
            || t.logicalX !== x
            || t.logicalY !== y
            || t.logicalW !== width
            || t.logicalH !== height;

        if (sizeChanged) {
            t.usedW = usedW;
            t.usedH = usedH;
            t.framebuffer.set_viewport(0, 0, usedW, usedH);
        }
        if (boxChanged) {
            t.logicalX = x;
            t.logicalY = y;
            t.logicalW = width;
            t.logicalH = height;
            t.framebuffer.orthographic(x, y, x + width, y + height, -1, 1);
        }
        return t;
    }

    _setUniform(t, name, value) {
        const loc = t.locations[name];
        if (loc >= 0 && t.appliedUniforms[name] !== value) {
            t.pipeline.set_uniform_1f(loc, value);
            t.appliedUniforms[name] = value;
        }
    }

    vfunc_paint(node, paintContext, flags) {
        const actor = this.get_actor();
        if (this._failed || _shaderLoadFailed || !actor ||
            (flags & Clutter.EffectPaintFlags.BYPASS_EFFECT) ||
            actor.width <= 0 || actor.height <= 0) {
            node.add_child(new Clutter.ActorNode(actor, -1));
            return;
        }

        const [x, y, width, height] = actor.has_clip
            ? actor.get_clip()
            : [0, 0, actor.width, actor.height];
        if (width <= 0 || height <= 0)
            return;

        try {
            const fb = paintContext?.get_framebuffer?.();
            const context = fb ? fb.get_context() : this._target?.context;
            if (!context) {
                node.add_child(new Clutter.ActorNode(actor, -1));
                return;
            }

            const resourceScale = Math.max(actor.get_resource_scale?.() ?? 1, 1);
            const themeScale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            const pad = actor.has_clip
                ? { left: 0, right: 0, top: 0, bottom: 0 }
                : this._readShadowPadding(actor);
            const fboX = x - pad.left;
            const fboY = y - pad.top;
            const fboW = width + pad.left + pad.right;
            const fboH = height + pad.top + pad.bottom;

            const t = this._ensureTarget(context, fboX, fboY, fboW, fboH, resourceScale);
            if (!t) {
                node.add_child(new Clutter.ActorNode(actor, -1));
                return;
            }

            const radius = this._readActorRadius(actor, themeScale);
            const p = this._params;
            this._setUniform(t, 'u_width', width);
            this._setUniform(t, 'u_height', height);
            this._setUniform(t, 'u_fbo_w', fboW);
            this._setUniform(t, 'u_fbo_h', fboH);
            this._setUniform(t, 'u_actor_x', x - fboX);
            this._setUniform(t, 'u_actor_y', y - fboY);
            this._setUniform(t, 'u_radius', radius);
            this._setUniform(t, 'u_bezel', p.bezel * themeScale);
            this._setUniform(t, 'u_strength', p.strength);
            this._setUniform(t, 'u_rim_width', p.rimWidth * themeScale);
            this._setUniform(t, 'u_specular', p.specular);
            this._setUniform(t, 'u_chromatic', p.chromatic);
            this._setUniform(t, 'u_tex_scale_x', t.usedW / t.texW);
            this._setUniform(t, 'u_tex_scale_y', t.usedH / t.texH);
            this._setUniform(t, 'u_tex_max_x', (t.usedW - 0.5) / t.texW);
            this._setUniform(t, 'u_tex_max_y', (t.usedH - 0.5) / t.texH);

            const layer = Clutter.LayerNode.new_to_framebuffer(t.framebuffer, t.pipeline);
            layer.set_name('RmsGlass input');
            layer.add_child(new Clutter.ActorNode(actor, 255));
            node.add_child(layer);

            const opacity = actor.get_paint_opacity() / 255;
            const color = getReusableColor();
            color.init_from_4f(opacity, opacity, opacity, opacity);
            t.pipeline.set_color(color);

            const output = new Clutter.PipelineNode(t.pipeline);
            output.set_name('RmsGlass output');
            const box = getReusableBox();
            box.init(fboX, fboY, fboX + fboW, fboY + fboH);
            output.add_rectangle(box);
            node.add_child(output);
        } catch (e) {
            this._failed = true;
            this.releaseTargets();
            console.warn(`[Refract my Shell] Refraction fallback: ${e.message}`);
            node.add_child(new Clutter.ActorNode(actor, -1));
        }
    }

    releaseTargets() {
        this._target = null;
    }

    vfunc_set_actor(actor) {
        if (this._watchedActor) {
            for (const id of [this._mappedId, this._visibleId, this._styleChangedId]) {
                if (!id)
                    continue;
                try {
                    this._watchedActor.disconnect(id);
                } catch (_e) {
                    // Actor already destroyed
                }
            }
        }
        if (this._themeContext && this._scaleChangedId) {
            try {
                this._themeContext.disconnect(this._scaleChangedId);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._mappedId = 0;
        this._visibleId = 0;
        this._styleChangedId = 0;
        this._watchedActor = null;
        this._cachedRadius = null;
        this._cachedShadowPad = null;
        this._scaleChangedId = 0;
        this._themeContext = null;
        this.releaseTargets();

        super.vfunc_set_actor(actor);

        if (actor) {
            this._watchedActor = actor;
            this._mappedId = actor.connect('notify::mapped', () => {
                if (!actor.mapped)
                    this.releaseTargets();
            });
            this._visibleId = actor.connect('notify::visible', () => {
                if (!actor.visible)
                    this.releaseTargets();
            });
            this._styleChangedId = actor.connect('style-changed', () => {
                this._cachedRadius = null;
                this._cachedShadowPad = null;
            });
            this._themeContext = St.ThemeContext.get_for_stage(global.stage);
            this._scaleChangedId = this._themeContext.connect('notify::scale-factor', () => {
                this._cachedRadius = null;
                this._cachedShadowPad = null;
                this.releaseTargets();
                this.queue_repaint();
            });
        }
    }
});
