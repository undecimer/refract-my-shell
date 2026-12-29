const DRAG_SENSITIVITY = 0.65;

export function computeProportionalDockRadius(iconSize) {
    return Math.max(12, Math.min(28, Math.round(iconSize * 0.36) + 2));
}

export function computeDhruvaBorderRadius(iconSize, scaleFactor = 1, blurEnabled = true) {
    const logicalR = Math.min(computeProportionalDockRadius(iconSize), Math.floor(iconSize * 0.45));
    const safeScale = Math.max(1, Number(scaleFactor) || 1);
    if (blurEnabled && safeScale > 1)
        return Math.max(6, Math.round(logicalR / safeScale));
    return logicalR;
}

export function quantizeIconSize(startSize, deltaPx, min, max, step = 2) {
    const raw = startSize + deltaPx * DRAG_SENSITIVITY;
    const snapped = Math.round(raw / step) * step;
    return Math.max(min, Math.min(max, snapped));
}
