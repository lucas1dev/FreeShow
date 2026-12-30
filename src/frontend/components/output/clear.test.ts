import { get } from "svelte/store"
import { beforeEach, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ calls: [] as string[], isCleared: true }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    const names = ["activeEdit", "activePage", "activePopup", "activeStage", "contextActive", "customMessageCredits", "drawSettings", "focusMode", "outLocked", "outputCache", "outputs", "outputSlideCache", "overlays", "overlayTimers", "playingAudio", "playingMetronome", "selected", "slideTimers", "topContextActive"]
    return Object.fromEntries(names.map((name) => [name, writable(null)]))
})
vi.mock("../../audio/audioFading", () => ({ clearAudio: () => h.calls.push("audio") }))
vi.mock("../../audio/audioPlayer", () => ({ AudioPlayer: { getAllPlaying: () => [] } }))
vi.mock("../actions/actions", () => ({ customActionActivation: () => {} }))
vi.mock("../drawer/audio/metronome", () => ({ startMetronome: () => {} }))
vi.mock("../helpers/array", () => ({ clone: structuredClone }))
vi.mock("../helpers/output", () => ({ clearOverlayTimer: () => {}, getAllActiveOutputIds: () => [], getAllActiveOutputs: () => [], isOutCleared: () => h.isCleared, setOutput: () => {} }))
vi.mock("../helpers/projectionPatterns", () => ({ stopPatterns: () => h.calls.push("pattern") }))
vi.mock("../helpers/shows", () => ({ _show: () => ({}) }))
vi.mock("../timeline/TimelinePlayback", () => ({ getActiveTimelinePlayback: () => null }))

import { activeEdit, activePopup, activeStage, contextActive, outLocked, outputs, outputSlideCache, overlays, overlayTimers, playingAudio, selected, slideTimers, topContextActive } from "../../stores"
import { clearAll } from "./clear"

beforeEach(() => {
    h.calls = []
    h.isCleared = true
    outLocked.set(false)
    activePopup.set(null)
    contextActive.set(false)
    topContextActive.set(false)
    selected.set({ id: null, data: [] } as any)
    activeEdit.set({ items: [] } as any)
    activeStage.set({ items: [] } as any)
    for (const store of [outputs, overlays, overlayTimers, playingAudio, slideTimers]) store.set({})
    outputSlideCache.set({ kept: true } as any)
})

it("Limpar tudo para o padrão de teste, também sem mais nada no ar", () => {
    clearAll()
    expect(h.calls).toEqual(["pattern"])

    h.isCleared = false
    h.calls = []
    clearAll(true)
    expect(h.calls).toEqual(["pattern", "audio"])
})

it("com as saídas bloqueadas, só o padrão para", () => {
    h.isCleared = false
    outLocked.set(true)
    for (const button of [false, true]) {
        h.calls = []
        clearAll(button)
        expect(h.calls).toEqual(["pattern"])
    }
    expect(get(outputSlideCache)).toEqual({ kept: true })
})

const guards = {
    "um popup": () => activePopup.set("confirm" as any),
    "um menu": () => contextActive.set(true),
    "o menu do topo": () => topContextActive.set(true),
    "uma seleção": () => selected.set({ id: "slide", data: [] } as any)
}
for (const [name, open] of Object.entries(guards)) {
    it(`o Escape que fecha ${name} não para o padrão, com ou sem bloqueio`, () => {
        h.isCleared = false
        open()
        for (const isLocked of [false, true]) {
            outLocked.set(isLocked)
            clearAll()
            expect(h.calls).toEqual([])
        }
        expect(get(outputSlideCache)).toEqual({ kept: true })
    })
}
