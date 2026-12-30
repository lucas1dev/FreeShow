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

export class App {
    outputs: { [id: string]: string } = {}
    private constructor(
        public app: ElectronApplication,
        private port: number,
        private dirs: tmp.DirResult[]
    ) {}

    static async launch(seeds: OutputSeed[], styles: object = {}, env: { [key: string]: string } = {}) {
        const store = tmp.dirSync({ unsafeCleanup: true })
        const data = tmp.dirSync({ unsafeCleanup: true })
        const chromium = tmp.dirSync({ unsafeCleanup: true })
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
        fs.writeFileSync(path.join(store.name, "config.json"), JSON.stringify({ loaded: true, dataPath: data.name }))
        fs.writeFileSync(path.join(store.name, "settings.json"), JSON.stringify({ initialized: true, alertUpdates: false, language: "en", outputs, ports: { remote: 5510, stage: 5511, companion: port - 1 }, serverData: { companion: { enabled: true } } }))
        fs.writeFileSync(path.join(store.name, "settings_synced.json"), JSON.stringify({ styles }))

        const app = await electron.launch({
            args: [".", "--no-sandbox", `--user-data-dir=${chromium.name}`],
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: "production", FS_MOCK_STORE_PATH: store.name, ...env }
        })
        const instance = new App(app, port, [store, data, chromium])
        await waitFor("the REST API to answer", 60_000, async () => (await instance.rest("get_output").catch(() => undefined)) !== undefined)
        return instance
    }

    async rest(action: string, data: object = {}) {
        const response = await fetch(`http://127.0.0.1:${this.port}/`, { method: "POST", headers: { "Content-Type": "application/json", Connection: "close" }, body: JSON.stringify({ action, ...data }) })
        if (response.status === 204) return null
        return (await response.json()).data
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
        // the quit flow also stops these: on macOS, the ones that announce FreeShow on the network
        for (const pid of helpers) stop(pid)
        // Chromium can hold its cache files for a moment after exit
        for (const dir of this.dirs) fs.rmSync(dir.name, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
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

function freePort(): Promise<number> {
    return new Promise((resolve) => {
        const server = net.createServer().listen(0, () => {
            const { port } = server.address() as net.AddressInfo
            server.close(() => resolve(port))
        })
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
