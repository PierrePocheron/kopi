function fit(pointer, size, start, length, margin) {
    const min = start + margin;
    const max = start + length - margin - size;
    if (max < min)
        return start;
    return Math.round(Math.min(Math.max(pointer, min), max));
}

export function placePanel({pointerX, pointerY, panelWidth, panelHeight, workArea, margin = 8}) {
    return {
        x: fit(pointerX, panelWidth, workArea.x, workArea.width, margin),
        y: fit(pointerY, panelHeight, workArea.y, workArea.height, margin),
    };
}
