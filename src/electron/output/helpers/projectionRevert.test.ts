import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RevertTimer } from "./projectionRevert"

describe("RevertTimer", () => {
    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => void vi.useRealTimers())

    function create() {
        const onRevert = vi.fn()
        return { timer: new RevertTimer(15000, onRevert), onRevert }
    }

    it("sem confirmação, reverte uma vez aos 15 s", () => {
        const { timer, onRevert } = create()
        timer.start()
        vi.advanceTimersByTime(14999)
        expect(onRevert).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1)
        expect(onRevert).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(60000)
        expect(onRevert).toHaveBeenCalledTimes(1)
    })

    it("confirmado no último instante, nunca reverte", () => {
        const { timer, onRevert } = create()
        timer.start()
        vi.advanceTimersByTime(14999)
        timer.confirm()
        vi.advanceTimersByTime(60000)
        expect(onRevert).not.toHaveBeenCalled()
    })

    it("iniciar de novo reinicia a contagem, sem duplicar a chamada", () => {
        const { timer, onRevert } = create()
        timer.start()
        vi.advanceTimersByTime(10000)
        timer.start()
        vi.advanceTimersByTime(14999)
        expect(onRevert).not.toHaveBeenCalled()
        vi.advanceTimersByTime(60000)
        expect(onRevert).toHaveBeenCalledTimes(1)
    })

    it("diz quanto falta, e zero quando não está contando", () => {
        const { timer } = create()
        expect(timer.remaining()).toBe(0)
        timer.start()
        vi.advanceTimersByTime(3000)
        expect(timer.remaining()).toBe(12000)
        timer.confirm()
        expect(timer.remaining()).toBe(0)
    })
})
