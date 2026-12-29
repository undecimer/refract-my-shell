const DRAG_SENSITIVITY = 0.65;

export function computeProportionalDockRadius(iconSize) {
    return Math.max(12, Math.min(28, Math.round(iconSize * 0.36) + 2));
}

export function computeDhruvaBorderRadius(iconSize, _scaleFactor = 1, _blurEnabled = true) {
    return Math.min(computeProportionalDockRadius(iconSize), Math.floor(iconSize * 0.45));
}

export function quantizeIconSize(startSize, deltaPx, min, max, step = 2) {
    const raw = startSize + deltaPx * DRAG_SENSITIVITY;
    const snapped = Math.round(raw / step) * step;
    return Math.max(min, Math.min(max, snapped));
}
