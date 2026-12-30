import type { Cropping, Resolution } from "../../../types/Settings"

/** Size and margins of the slide in the window of an output: centered in what the cropping leaves. Everything in px of that window */
export function croppingStyle(cropping: Cropping | undefined, slide: Resolution, window: Resolution, outputResolutionAsRatio = false): string {
    // values may be stored as strings — parse to numbers to avoid string concatenation
    const top = Number(cropping?.top) || 0
    const bottom = Number(cropping?.bottom) || 0
    const left = Number(cropping?.left) || 0
    const right = Number(cropping?.right) || 0

    const minusHeight = top + bottom
    const minusWidth = right + left

    let style = ""
    if (outputResolutionAsRatio) {
        if (!minusHeight && !minusWidth) return ""

        style += `margin-top: ${top}px;`
        style += `margin-bottom: ${bottom}px;`
        style += `margin-inline-start: ${left}px;`
        style += `margin-inline-end: ${right}px;`
        style += `width: calc(100% - ${minusWidth}px);`
        style += `height: calc(100% - ${minusHeight}px);`
        style += `aspect-ratio: auto;`

        return style
    }

    let paddingSides = 0
    let paddingTops = 0
    const slideAR = slide.width / slide.height
    const availableWidth = window.width - minusWidth
    const availableHeight = window.height - minusHeight

    if (availableWidth / availableHeight >= slideAR) {
        // slide is constrained by available height — compute leftover horizontal space on each side
        paddingSides = (availableWidth - availableHeight * slideAR) / 2
    } else {
        // slide is constrained by available width — compute leftover vertical space on each side
        paddingTops = (availableHeight - availableWidth / slideAR) / 2
    }

    // less than a pixel is only the rounding of a common size, as 1366x768
    if (paddingSides < 1) paddingSides = 0
    if (paddingTops < 1) paddingTops = 0

    // nothing to apply
    if (!minusHeight && !minusWidth && !paddingSides && !paddingTops) return ""

    style += `margin-top: ${top + paddingTops}px;`
    style += `margin-bottom: ${bottom + paddingTops}px;`

    const totalHorizontalMargin = minusWidth + paddingSides * 2
    style += `width: calc(100% - ${totalHorizontalMargin}px);`
    style += `margin-inline-end: ${right + paddingSides}px;`
    style += `margin-inline-start: ${left + paddingSides}px;`
    style += `height: auto;`

    return style
}
