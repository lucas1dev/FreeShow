// Starts the built app with its own temporary data, for the output tests

import { execFileSync, spawn } from "child_process"
import fs from "fs"
import net from "net"
import path from "path"
import { _electron as electron, type ElectronApplication } from "playwright"
import tmp from "tmp"

export const ROOT = path.resolve(__dirname, "../../..")

/** `fields`: any other output settings, replacing the ones an OMT output gets here */
export type OutputSeed = { id: string; name: string; width: number; height: number; fps: number; style?: string; fields?: object }

type Dirs = { store: tmp.DirResult; data: tmp.DirResult; chromium: tmp.DirResult }

export class App {
    outputs: { [id: string]: string } = {}
    private constructor(
        public app: ElectronApplication,
        private port: number,
        private dirs: Dirs,
        private env: { [key: string]: string }
    ) {}

    static async launch(seeds: OutputSeed[], styles: object = {}, env: { [key: string]: string } = {}, settings: object = {}, config: object = {}) {
        const [store, data, chromium] = Array.from({ length: 3 }, () => tmp.dirSync({ unsafeCleanup: true }))
        const dirs = { store, data, chromium }
        const port = await freePort()

        const outputs = Object.fromEntries(
            seeds.map((o) => [
                o.id,
                {
                    enabled: true,
                    active: true,
                    name: o.name,
                    color: "#F0008C",
                    bounds: { x: 0, y: 0, width: o.width, height: o.height },
                    forcedResolution: { width: o.width, height: o.height },
                    screen: null,
                    invisible: true,
                    omt: true,
                    omtData: { name: `FreeShow Test ${o.name}`, framerate: String(o.fps) },
                    style: o.style || "",
                    show: {},
                    ...o.fields
                }
            ])
        )
        fs.writeFileSync(path.join(store.name, "config.json"), JSON.stringify({ loaded: true, dataPath: data.name, ...config }))
        fs.writeFileSync(path.join(store.name, "settings.json"), JSON.stringify({ initialized: true, alertUpdates: false, language: "en", outputs, ports: { remote: 5510, stage: 5511, companion: port - 1 }, serverData: { companion: { enabled: true } }, ...settings }))
        fs.writeFileSync(path.join(store.name, "settings_synced.json"), JSON.stringify({ styles }))

        const instance = new App(await App.start(dirs, env), port, dirs, env)
        await instance.isReady()
        return instance
    }

    private static start({ store, chromium }: Dirs, env: { [key: string]: string }) {
        return electron.launch({
            args: [".", "--no-sandbox", `--user-data-dir=${chromium.name}`],
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: "production", FS_MOCK_STORE_PATH: store.name, ...env }
        })
    }

    private async isReady() {
        await waitFor("the REST API to answer", 60_000, async () => (await this.rest("get_output").catch(() => undefined)) !== undefined)
    }

    /** leaves as a person does, with the close button of the window or with Cmd+Q, and opens the app again with the same data */
    async reopen(leave: "close button" | "quit") {
        const child = this.app.process()
        const helpers = childrenOf(child.pid)
        const exited = new Promise((r) => child.once("exit", r))
        const asked = this.app.evaluate(({ app, BrowserWindow }, leave) => {
            if (leave === "quit") app.quit()
            else
                BrowserWindow.getAllWindows()
                    .find((window) => window.getTitle().startsWith("FreeShow") && window.isVisible() && !window.isAlwaysOnTop())!
                    .close()
        }, leave)
        asked.catch(() => {}) // it can be gone before it answers
        await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error(`The app is still open 20 s after: ${leave}`)), 20_000))])
        for (const pid of helpers) stop(pid)

        this.app = await App.start(this.dirs, this.env)
        await this.isReady()
    }

    async rest(action: string, data: object = {}) {
        const response = await fetch(`http://127.0.0.1:${this.port}/`, { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ action, ...data }) })
        if (response.status === 204) return null
        return (await response.json()).data
    }

    /** as they are on the disk */
    settings(): any {
        return JSON.parse(fs.readFileSync(path.join(this.dirs.store.name, "settings.json"), "utf8"))
    }

    // exits without the quit flow, which can wait on prompts
    async close() {
        const child = this.app.process()
        const helpers = childrenOf(child.pid)
        const exited = new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r(null)))
        this.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))])
        if (child.exitCode === null && child.pid) {
            if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"])
            else child.kill("SIGKILL")
        }
        // on macOS, the ones that announce FreeShow on the network go on without it
        for (const pid of helpers) stop(pid)
        // Chromium can hold its cache files for a moment after exit
        for (const dir of Object.values(this.dirs)) fs.rmSync(dir.name, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
}

/** the processes that process `pid` started and are still running */
function childrenOf(pid: number | undefined): number[] {
    if (!pid || process.platform === "win32") return []
    const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).trim().split("\n")
    return rows.map((row) => row.trim().split(/\s+/).map(Number)).flatMap(([child, parent]) => (parent === pid ? [child] : []))
}

function stop(pid: number) {
    try {
        process.kill(pid)
    } catch {
        // it ended with the app
    }
}

// The app also uses the one before it: always an even one, so two apps opened at the same moment do not share any.
// Not from the system: macOS gives them in sequence, and Linux only odd ones
async function freePort(): Promise<number> {
    const port = 20_000 + 2 * Math.floor(Math.random() * 6_000)
    return (await isFree(port - 1)) && (await isFree(port)) ? port : freePort()
}

function isFree(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const server = net.createServer().once("error", () => resolve(false))
        server.listen(port, () => server.close(() => resolve(true)))
    })
}

// polls until the check passes; the limit only decides when to give up
export async function waitFor(what: string, limitMs: number, check: () => Promise<boolean>, detail?: () => Promise<unknown>) {
    const start = Date.now()
    while (Date.now() - start < limitMs) {
        if (await check()) return Date.now() - start
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`Timed out waiting for ${what}${detail ? `: ${JSON.stringify(await detail())}` : ""}`)
}
