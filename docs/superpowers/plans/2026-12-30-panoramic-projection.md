# Projeção panorâmica: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar uma saída do FreeShow como uma única imagem em dois ou mais projetores, com emenda invisível e calibração guiada.

**Architecture:** Uma saída `invisible` renderiza a tela virtual inteira uma vez, fora da tela. O worker de captura entrega o mesmo frame a uma janela por projetor. Cada janela desenha seu recorte em WebGL, com geometria, mesclagem e correção de cor.

**Tech Stack:** Electron 45, Svelte 3, TypeScript 4.9, WebGL 1, vitest, Playwright. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-30-panoramic-projection-design.md`

**Protótipo:** [Figma](https://www.figma.com/design/AHxhvW07hrtWMhzOU7Rm1w/FreeShow?node-id=0-1). O número da tela citado em cada tarefa é o do Figma.

## Global Constraints

- Referência: 2 projetores de 1920 × 1080, sobreposição de 288 px, tela virtual de 3552 × 1080.
- Alvo de desempenho: 60 fps no Mac mini M4, com vídeo 1080p60 e letras.
- Sem projeção panorâmica configurada, nenhum caminho de código existente muda de comportamento. Exceção: os defeitos do modo normal que o teste do CP3 encontrou (ver "Correções do teste do CP3").
- `Output.blending` continua funcionando como hoje.
- Cada janela apresenta um quadro por atualização da tela, a partir de uma fila de até 2. Desenhar na chegada perde quadros (medido no CP0).
- Todo peso de mesclagem é elevado a `1/gama`. Gama padrão: `2.2`, faixa de `1.0` a `3.0`.
- Cada emenda tem um único início e fim, compartilhado pelos dois projetores. Nunca uma largura por projetor: a luz deixa de somar 100%.
- Id de janela de projetor: `<outputId>#<projectorId>`.
- Textos novos entram em `public/lang/en.json` e `public/lang/pt_BR.json`, na seção `projection`.
- Rótulo da calibração salva é "Local", nunca "Perfil".
- Formatação: `npm run test:format`. Tipos: `npm run test:svelte` e `npm run build:electron:dev`.

## Review Focus

1. **Tela do operador escolhida como projetor:** deve ser recusada, porque a janela cobriria os controles. (Tarefa 2)
2. **Cabo solto no meio do culto:** o outro projetor não pisca, e a janela volta sozinha com a mesma calibração. (Tarefa 11)
3. **macOS troca o id da tela depois de reiniciar:** o projetor é encontrado por nome e resolução. (Tarefas 10 e 11)
4. **Projetores com taxas diferentes (60 e 144 Hz):** o app avisa, porque uma tela adianta até dois quadros em relação à outra. A composição roda na menor taxa. (Tarefas 2 e 3)
5. **Contexto WebGL perdido:** a janela se recupera no frame seguinte, sem tela preta permanente. (Tarefa 6)

## Checkpoints

Cada checkpoint termina com algo visível na parede e uma decisão sua. O trabalho seguinte só começa depois do "sim".

**Sem acesso ao Mac mini por enquanto:** o CP1 pode começar com a medida parcial do MacBook Air M4. A medida de 30 minutos no Mac mini com os dois projetores continua obrigatória antes do CP4. Se ela falhar, muda só a entrega dos quadros (Tarefa 3).

| | Entrega | Como aprovar | Se falhar |
|---|---|---|---|
| **CP0** | Medição do caminho de frames, código descartável | Metas da Tarefa 1 cumpridas no Mac mini com 2 telas | Testar o recorte antes do envio, depois `sharedTexture`, depois 30 fps |
| **CP1** | Dois projetores, uma imagem, emenda ainda visível | Uma faixa em movimento cruza as telas sem quebrar | Não avança para mesclagem |
| **CP2** | Emenda invisível em tela branca | Branco e cinza 50% sem faixa, a 5 m da parede | Ajustar gama e preto, repetir |
| **CP3** | Imagem alinhada por cantos e malha | Grades coincidem em uma linha branca só | Revisar montagem física antes do código |
| **CP4** | Uso real por um voluntário | Uma pessoa sem treino calibra só com a tela do app | Voltar ao Figma no passo em que travou |
| **CP5** | 3+ projetores, coluna, Windows e Linux | Testes automáticos e um ensaio completo por sistema | O sistema que falhar sai da versão |

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/types/Projection.ts` (novo) | Tipos, valores padrão, layout da tela virtual e validação |
| `src/types/projectionMath.ts` (novo) | Curvas, gama, homografia e malha. Funções puras, sem Electron nem DOM |
| `src/electron/output/helpers/ProjectionWindows.ts` (novo) | Janelas dos projetores: abrir, posicionar, reconectar, reverter |
| `src/frontend/components/output/projection/ProjectionRenderer.ts` (novo) | WebGL de uma janela |
| `src/frontend/ProjectorOutput.svelte` (novo) | Página da janela de projetor |
| `src/frontend/components/settings/projection/*.svelte` (novos) | As quatro etapas e o painel do operador |
| `OutputLifecycle.ts`, `OutputPresenter.ts`, `OutputVisibility.ts`, `senderWorker.ts` | Pontos de encaixe, mudanças pequenas |

---

## CP0: provar o caminho

### Task 1: Medir antes de construir

**Files:**
- Create: `docs/superpowers/specs/2026-12-30-panoramic-projection-cp0.md` (resultados)
- Código do spike: branch `spike/projection`, não será aproveitado

- [x] **Step 1: Criar o fork e a base.** Feito: `origin` é `lucas1dev/FreeShow` e `upstream` é `ChurchApps/FreeShow`.

- [x] **Step 2: Confirmar a base.** Feito, com falhas que já vêm do projeto original. Estão em `2026-12-30-panoramic-projection-cp0.md`.

Run: `npm install && npm run test:unit`
Expected: todos os testes passam. Anotar falhas que já existiam.

- [x] **Step 3: Montar o spike.** Feito na branch `spike/projection`. Com `FS_PROJECTION_SPIKE=1`, uma saída `invisible` de 3552 × 1080 envia o mesmo frame a duas janelas em tela cheia. Cada uma recorta sua região no fragment shader. Sem interface e sem mesclagem.

- [ ] **Step 4: Medir por 30 minutos** (`FS_PROJECTION_SPIKE_MODE=queue node config/testing/outputs/projection-spike.mjs 1800`) no Mac mini M4, com vídeo 1080p60, uma letra animada e `FS_CAP_STATS=1`.

| Medida | Meta |
|---|---|
| Tamanho do frame capturado | exatamente 3552 × 1080, inclusive com tela Retina conectada |
| Frames apresentados por janela | média ≥ 59 fps |
| Frames perdidos | < 1% |
| Diferença entre janelas (mesmo frame, relógio do `requestAnimationFrame`) | ≤ 16,7 ms em 99% dos frames |
| Queda entre o minuto 1 e o minuto 30 | ≤ 2 fps |

- [ ] **Step 5: Filmar a barra em movimento** a 240 fps com o celular e anotar se ela quebra na emenda. É a única medida que inclui os projetores.

- [ ] **Step 6: Registrar os números e decidir.** Se uma meta falhar, testar nesta ordem: recortar no worker antes de enviar (1,00 em vez de 1,84 GB/s); uma única janela cobrindo as duas telas; `sharedTexture`.

**➡ CHECKPOINT 0:** apresentar a tabela preenchida e pedir a decisão.

---

## CP1: duas telas, uma imagem

### Task 2: Modelo e layout da tela virtual

**Files:**
- Create: `src/types/Projection.ts`
- Modify: `src/types/Output.ts:19` (adicionar `projection?: ProjectionConfig`)
- Test: `src/types/Projection.test.ts`

**Interfaces:**
- Produces:

```ts
export type Size = { width: number; height: number }
export type Rect = Size & { x: number; y: number }
export type Point = { x: number; y: number }
export type Seam = { start: number; end: number } // px na tela virtual, no eixo do arranjo
export type BlendCurve = "cosine" | "linear" | "smooth" // smooth: 3t² − 2t³
export type Corners = [Point, Point, Point, Point] // TL, TR, BR, BL; 0..1 no projetor
export type ProjectionMesh = { cols: number; rows: number; offsets: Point[]; smooth: boolean } // deslocamentos 0..1

export interface ProjectorConfig {
    id: string // "p1", "p2"...
    name: string
    screen: { id: string; label: string; width: number; height: number } | null // width e height em px físicos
    output: Size
    region: Rect // px na tela virtual; pode passar da borda, e a sobra fica preta
    corners: Corners
    mesh: ProjectionMesh | null
    brightness: number // 0..1
    gain: [number, number, number]
}
export interface ProjectionConfig {
    enabled: boolean
    canvas: Size
    arrangement: "row" | "column"
    layout: "auto" | "manual" // manual: início e largura por projetor
    overlap: number // px, só no modo auto
    seams: Seam[] // seams[i]: entre projectors[i] e projectors[i + 1]
    curve: BlendCurve
    gamma: number
    blackLevel: number // 0..0.2
    onLost: "keep" | "fit"
    projectors: ProjectorConfig[]
}
export type DisplayInfo = { id: string; label: string; bounds: Rect; scaleFactor: number; frequency: number } // bounds em pontos, como no Electron
export type ProjectionIssue = { code: "no_display" | "missing_display" | "duplicate_display" | "operator_display" | "no_overlap" | "triple_overlap" | "mixed_refresh"; projectorId: string }

export function createProjection(count?: number, output?: Size, overlap?: number): ProjectionConfig
export function applyLayout(config: ProjectionConfig, patch: Partial<Pick<ProjectionConfig, "arrangement" | "overlap">> & { count?: number }): ProjectionConfig
export function setRegion(config: ProjectionConfig, projectorId: string, region: { start: number; size: number }): ProjectionConfig
export function setSeam(config: ProjectionConfig, index: number, seam: Seam): ProjectionConfig
export function physicalOverlap(config: ProjectionConfig, index: number): Seam
export function seamCuts(config: ProjectionConfig, index: number): { before: number; after: number } // px apagados no fim do projetor i e no começo do i + 1
export function setScreen(config: ProjectionConfig, projectorId: string, display: DisplayInfo | null): ProjectionConfig
export function validateProjection(config: ProjectionConfig, displays: DisplayInfo[], operatorDisplayId: string): ProjectionIssue[]
export function blockingIssues(issues: ProjectionIssue[]): ProjectionIssue[] // todos, menos mixed_refresh, que é só aviso
export function projectorTargetId(outputId: string, projectorId: string): string
```

- [x] **Step 1: Escrever os testes que falham**

```ts
it("cria a tela virtual de referência", () => {
    const p = createProjection()
    expect(p.canvas).toEqual({ width: 3552, height: 1080 })
    expect(p.projectors.map((a) => a.region.x)).toEqual([0, 1632])
    expect(p.seams).toEqual([{ start: 1632, end: 1920 }])
})
it("aceita três projetores e coluna", () => {
    expect(applyLayout(createProjection(), { count: 3 }).canvas.width).toBe(5184)
    const column = applyLayout(createProjection(), { arrangement: "column", overlap: 162 })
    expect(column.canvas).toEqual({ width: 1920, height: 1998 })
    expect(column.projectors[1].region.y).toBe(918)
})
it("mudar o layout preserva tela, cantos e brilho de cada projetor", () => {
    const p = createProjection()
    p.projectors[0].brightness = 0.94
    expect(applyLayout(p, { overlap: 384 }).projectors[0].brightness).toBe(0.94)
})
it("limita a sobreposição a metade do projetor", () => {
    expect(applyLayout(createProjection(), { overlap: 5000 }).overlap).toBe(960)
})
it("cortes desiguais saem de um único início e fim", () => {
    const p = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
    expect(physicalOverlap(p, 0)).toEqual({ start: 1632, end: 1920 })
    expect(seamCuts(p, 0)).toEqual({ before: 80, after: 48 })
})
it("a mesclagem não sai da sobreposição física", () => {
    expect(setSeam(createProjection(), 0, { start: 1500, end: 2000 }).seams[0]).toEqual({ start: 1632, end: 1920 })
})
it("projetores com larguras diferentes", () => {
    let p = setRegion(createProjection(), "p1", { start: 0, size: 2000 })
    p = setRegion(p, "p2", { start: 1712, size: 1840 })
    expect(p.layout).toBe("manual")
    expect(p.canvas).toEqual({ width: 3552, height: 1034 })
    expect(p.projectors[0].region).toEqual({ x: 0, y: -46, width: 2000, height: 1125 })
    expect(p.projectors[1].region).toEqual({ x: 1712, y: -1, width: 1840, height: 1035 })
    expect(p.seams[0]).toEqual({ start: 1712, end: 2000 })
})
it("acusa projetores sem sobreposição", () => {
    // setRegion("p2", { start: 2100, size: 1920 }) → no_overlap no P2, e a última emenda válida é mantida
    // três projetores em que P1 e P3 se cruzam → triple_overlap no P3
})
it("avisa quando as taxas diferem", () => {
    // P1 a 60 Hz, P2 a 144 Hz → mixed_refresh no P2. 59,94 e 60 Hz contam como iguais
})
it("recusa a tela do operador, tela repetida e tela ausente", () => {
    // displays: "1" (operador), "2". P1 em "1", P2 em "9" → operator_display, missing_display
    // P1 e P2 em "2" → duplicate_display no P2
    // screen: null → no_display
})
it("escolher a tela ajusta a saída ao tamanho físico dela", () => {
    // tela de 960 × 540 pontos com scaleFactor 2 → screen e output em 1920 × 1080, layout e emendas intocados
    // tela de 1280 × 800 no P2, modo auto → output 1280 × 800, region 1920 × 1200, canvas continua 3552 × 1080
    // null → screen null, output mantido
})
it("não muda o objeto recebido", () => {
    // applyLayout, setRegion, setSeam e setScreen devolvem uma cópia
})
```

- [x] **Step 2: Rodar e ver falhar.** Run: `npx vitest run --config config/testing/vitest.config.ts src/types/Projection.test.ts`. Expected: FAIL, módulo não encontrado.
- [x] **Step 3: Implementar `src/types/Projection.ts`** com as assinaturas acima e estas regras:
  - A altura de cada região segue a proporção do projetor. A altura da tela virtual é a menor delas, arredondada para baixo até um número par.
  - `region.y = Math.floor((canvas.height - region.height) / 2)`. O ajuste fino fica com os cantos da etapa Geometria.
  - O menor início vira 0, e regiões e emendas andam juntas.
  - Uma emenda que ocupava a sobreposição inteira continua ocupando depois de `setRegion`. Uma emenda ajustada à mão é limitada à nova sobreposição. A largura mínima é de 8 px.
  - `applyLayout` volta ao modo `auto`, com larguras iguais e emendas ocupando a sobreposição inteira. No eixo do arranjo, toda região tem o tamanho da saída do primeiro projetor. O mínimo é 2 projetores.
  - Em coluna, os eixos se invertem: `start` e `size` são verticais, a largura segue a proporção e a tela virtual tem a menor largura.
  - Medidas calculadas por proporção são arredondadas com `Math.round`.
  - `createProjection` devolve `enabled: true`, `layout: "auto"`, `curve: "cosine"`, `gamma: 2.2`, `blackLevel: 0`, `onLost: "keep"`. Projetores: ids `p1`, `p2`..., nomes `P1`, `P2`..., `screen: null`, cantos na identidade, `mesh: null`, `brightness: 1`, `gain: [1, 1, 1]`.
  - `physicalOverlap` sem cruzamento devolve `start >= end`. Nesse caso `setSeam` não muda nada e `seamCuts` devolve zeros.
  - `mixed_refresh` compara `Math.round(frequency)` com a do primeiro projetor que tem tela.
- [x] **Step 4: Rodar e ver passar.** Mesmo comando. Expected: PASS.
- [x] **Step 5: Commit** `feat(projection): canvas model and layout`

### Task 3: Entregar o frame a cada projetor

**Files:**
- Create: `src/electron/output/helpers/ProjectionWindows.ts`, `src/electron/output/helpers/projectionTargets.ts`
- Modify: `src/electron/output/helpers/OutputPresenter.ts` (`isPresenting`, `wire`, `presentConnected`)
- Modify: `src/electron/output/helpers/OutputLifecycle.ts:664` (`presentFps`), `:1122-1128` (`presentMembers`), `:1547` (`removeOutput`), `initListeners` (telas)
- Modify: `src/electron/capture/SenderCapture.ts:35`, `src/electron/capture/senderWorker.ts:1023-1038`
- Modify: `src/electron/index.ts:248` (`loadWindowContent` aceita `"projector"`)
- Test: `src/electron/output/helpers/projectionTargets.test.ts`

**Interfaces:**
- Consumes: `ProjectionConfig`, `projectorTargetId`
- Produces:

```ts
// projectionTargets.ts, sem importar Electron, para ser testável
export function presentTargetsFor(outputId: string, activeProjectorIds: string[]): string[] // sem projetores → [outputId]
export function lowestRefresh(frequencies: number[], fallback: number): number
export function outputIdOf(targetId: string): string // "abc#p1" → "abc"; "abc" → "abc"
export function windowedBounds(index: number, count: number, output: Size, workArea: Rect, scaleFactor: number): Rect

// ProjectionWindows.ts
static environment(): { displays: DisplayInfo[]; operatorDisplayId: string; windowed: boolean }
static issues(config: ProjectionConfig): ProjectionIssue[] // validateProjection com environment(); em modo janela, sem no_display
static show(outputId: string, config: ProjectionConfig): boolean // false: há problema que impede, nada é aberto
static syncDisplays(): void // telas mudaram
static hide(outputId: string): void
static update(outputId: string, config: ProjectionConfig): void // envia PROJECTION às janelas, sem recriar; abre, fecha ou move só as que mudaram de tela
static remove(outputId: string): void
static isActive(outputId: string): boolean
static getWindow(targetId: string): BrowserWindow | null
static targets(outputId: string): string[]
```

- `CaptureFrameOpts.presentTargets?: { [outputId: string]: string[] }`

- [x] **Step 1: Testes que falham**

```ts
expect(presentTargetsFor("abc", [])).toEqual(["abc"])
expect(presentTargetsFor("abc", ["p1", "p2"])).toEqual(["abc#p1", "abc#p2"])
expect(lowestRefresh([60, 144], 60)).toBe(60)
expect(lowestRefresh([], 60)).toBe(60)
expect(lowestRefresh([59.94, 60], 60)).toBe(60)
expect(outputIdOf("abc#p1")).toBe("abc")
expect(outputIdOf("abc")).toBe("abc")
// tela Retina de 1710 × 1073 pontos: 960 × 540 pontos por janela, P1 à esquerda e P2 à direita, embaixo
expect(windowedBounds(0, 2, { width: 1920, height: 1080 }, { x: 0, y: 34, width: 1710, height: 1039 }, 2)).toEqual({ x: 0, y: 533, width: 960, height: 540 })
expect(windowedBounds(1, 2, { width: 1920, height: 1080 }, { x: 0, y: 34, width: 1710, height: 1039 }, 2)).toEqual({ x: 750, y: 533, width: 960, height: 540 })
```

- [x] **Step 2: Rodar e ver falhar.** Run: `npx vitest run --config config/testing/vitest.config.ts src/electron/output/helpers/projectionTargets.test.ts`
- [x] **Step 3: Implementar as funções e ver passar.**
- [x] **Step 4: Implementar `ProjectionWindows`.** Uma `BrowserWindow` por projetor, com `outputOptions` e os bounds da tela escolhida, movimento bloqueado, `loadWindowContent(window, "projector")`. Mostrar com `OutputVisibility.showWindow`. Estas janelas não entram em `OutputHelper.setOutput`.
  - **Segurança:** `show` recusa quando `blockingIssues(issues(config))` não está vazio. A tela do operador é a que contém a janela principal. A verificação fica no processo principal porque as telas podem ter mudado desde a configuração.
  - **Tela que some:** `syncDisplays` fecha a janela cuja tela não existe mais, para o macOS não jogá-la sobre os controles, e reposiciona as que mudaram de lugar. Reabrir sozinho é a Tarefa 11. É chamada nos três eventos de tela de `initListeners`.
  - **Modo janela:** com `FS_PROJECTION_WINDOWED=1`, um projetor com `screen: null` abre em `windowedBounds` na tela principal. Serve para os testes automáticos e para experimentar sem projetor. Sem a variável, nada muda.
- [x] **Step 5: Ligar o caminho de frames.** `OutputPresenter.isPresenting(id)` também é verdadeiro quando `ProjectionWindows.isActive(id)`. `wire(targetId)` procura a janela em `ProjectionWindows.getWindow` antes de `OutputHelper`. `presentConnected` traz o id da janela: `requestRepaint` recebe `outputIdOf(targetId)`. Ligar instala o `presentMessageHandler` e conecta as janelas mesmo sem `OutputPresenter.start`; desligar limpa `wanted` e envia `presentReset`. O worker chama `server.deliver(target, "PRESENT", m, frame, now)` para cada item de `presentTargets?.[m] || [m]`.
- [x] **Step 6: Taxa e limpeza.** `presentFps` usa `lowestRefresh` das telas dos projetores. Hoje ele usa a tela que mais cruza os bounds da saída, que para uma saída oculta não é a do projetor. `getOsrTargetInterval` e `updateRenderRate` já leem `presentFps`, então o limite dos picos acompanha. Depois de `show` e `hide`, chamar `CaptureHelper.updateRenderRate`. `removeOutput` chama `ProjectionWindows.remove(id)`.
- [x] **Step 7: Verificar que nada mudou sem projeção.** Run: `npm run build:electron:dev && npm run test:unit`. Expected: compila e passa.
- [x] **Step 8: Commit** `feat(projection): deliver one frame to several projector windows`

### Task 4: Janela do projetor, ligar e desligar

**Files:**
- Create: `src/frontend/ProjectorOutput.svelte`, `src/frontend/components/output/projection/ProjectionRenderer.ts`
- Modify: `src/frontend/App.svelte:78-86`, `src/frontend/utils/startup.ts:48`, `src/frontend/stores.ts:37` (`currentWindow` aceita `"projector"`), `src/frontend/utils/streamPort.ts` (posse do buffer)
- Modify: `src/electron/output/helpers/OutputVisibility.ts:44-50`, `src/electron/output/helpers/OutputValues.ts` (chave `projection`)
- Modify: `src/frontend/components/helpers/output.ts:115-137` (`toggleOutputs`), `src/frontend/components/main/Top.svelte:22`, `src/frontend/utils/receivers.ts:120`
- Modify: `config/testing/outputs/playwright.config.ts:5` (`testMatch: "*.test.ts"`, hoje só aceita `outputs.test.ts`)
- Test: `config/testing/outputs/projection.test.ts`

**Interfaces:**
- Produces:

```ts
export class ProjectionRenderer {
    configure(projector: ProjectorConfig, config: ProjectionConfig): void
    draw(canvas: HTMLCanvasElement, frame: StreamFrame): boolean // false: sem WebGL
    destroy(): void
}
```

- Mensagem `OUTPUT` / `PROJECTION`: `{ projectorId: string; config: ProjectionConfig }`

- [x] **Step 1: Teste Playwright que falha.** Abrir o app com uma saída `invisible` de 3552 × 1080, `projection.enabled`, dois projetores e um estilo com metade esquerda vermelha e metade direita verde. Aproveitar `App.launch` de `outputs.test.ts`, movendo-o para `config/testing/outputs/app.ts`. `FS_PROJECTION_WINDOWED=1` e `screen: null` nos dois projetores, para rodar em máquina de um monitor. Capturar as duas janelas em pixels físicos: a de P1 é vermelha em x = 100 e a de P2 é verde em x = 1800, na escala de 1920. Desligar e ligar de novo: as janelas somem e voltam com a mesma imagem.
- [x] **Step 2: Rodar e ver falhar.** Run: `npm run build && npx playwright test --config config/testing/outputs/playwright.config.ts projection`
- [x] **Step 3: Implementar o recorte.** O canvas tem o tamanho físico da tela (`innerWidth × devicePixelRatio`), não o do frame. A região é escalada para o projetor inteiro. O que passa da tela virtual fica preto: com P1 em 2000 × 1125 e y = −46, a linha 10 é preta e a linha 540 mostra o conteúdo.
- [x] **Step 4: Apresentar no ritmo da tela.** `src/frontend/components/output/projection/frameQueue.ts` exporta `class FrameQueue<T> { constructor(max: number, onDrop: (frame: T) => void); push(frame: T): void; next(): T | null }`. A página chama `next()` uma vez por `requestAnimationFrame`. Teste em `frameQueue.test.ts`: com `max` 2, três `push` seguidos descartam o mais antigo; `next()` devolve na ordem de chegada; fila vazia devolve `null`. O buffer só volta ao preload depois de desenhado ou descartado. Hoje `streamPort.ts` o transfere de volta logo após o despacho, o que esvaziaria a fila. `StreamFrameData` ganha `hold?: () => () => void`: quem chama `hold()` adia a devolução e recebe a função que a faz. Quem não chama continua como hoje. Vale também para o WebSocket.
- [x] **Step 5: Ligar e desligar.** Em `toggleOutput`, uma saída com `projection.enabled` chama `ProjectionWindows.show` ou `hide` e devolve o resultado (`true` ou `false`) em vez de `"invisible"`. Se `show` recusar e não for `autoStartup`, mostrar o alerta `projection.error_displays`. Em `toggleOutputs`, `Top.svelte` e `OUTPUT_STATE` (`receivers.ts`), o filtro de saídas visíveis passa a incluir as que têm `projection.enabled`. Sem isso o botão de ligar inverte o estado.
- [x] **Step 6: Rodar e ver passar.** Mesmo comando do Step 2.
- [x] **Step 7: Commit** `feat(projection): projector windows`

### Task 5: Criar e configurar pela interface (telas 02, 03, 03b e 09)

**Files:**
- Modify: `src/frontend/components/main/popups/OutputSetup.svelte:10-13`, `src/frontend/components/settings/tabs/OutputsTabs.svelte:89-150`, `src/frontend/components/settings/tabs/Outputs.svelte`
- Create: `src/frontend/components/settings/projection/ProjectionSettings.svelte`, `ProjectionScreens.svelte`, `ProjectionPanel.svelte`
- Create: `src/frontend/components/main/popups/ConfirmProjection.svelte`; registrar em `src/frontend/utils/popup.ts`
- Modify: `src/electron/output/helpers/ProjectionWindows.ts`, `src/electron/output/OutputHelper.ts` (mensagens), `src/types/IPC/Main.ts` e `src/electron/IPC/responsesMain.ts` (`PROJECTION_DISPLAYS`), `src/frontend/utils/renderSignature.ts:24` (canais novos não mudam a imagem)
- Test: `src/electron/output/helpers/projectionRevert.test.ts`

**Interfaces:**
- Produces: `class RevertTimer { constructor(ms: number, onRevert: () => void); start(): void; confirm(): void; remaining(): number }`, em `projectionRevert.ts`
- `Main.PROJECTION_DISPLAYS` devolve `ProjectionWindows.environment()`. O mesmo dado chega por `OUTPUT` / `PROJECTION_DISPLAYS` quando as telas mudam.
- `OUTPUT`, da interface para o processo principal: `PROJECTION_START { id, config }`, `PROJECTION_CONFIRM { id }`, `PROJECTION_REVERT { id }`.
- `OUTPUT`, do processo principal para a interface: `PROJECTION_REVERTED { id, config: ProjectionConfig | null }`. `null`: estava desligada. O estado ligado ou desligado continua em `OUTPUT_STATE`.

- [x] **Step 1: Teste que falha, com `vi.useFakeTimers()`.** Sem `confirm()`, `onRevert` roda uma vez aos 15 000 ms. Com `confirm()` aos 14 999 ms, nunca roda. Dois `start()` seguidos reiniciam a contagem e não duplicam a chamada.
- [x] **Step 2: Implementar e ver passar.** O temporizador vive no processo principal: precisa funcionar mesmo com a tela do operador coberta.
- [x] **Step 3: Criar a saída.** "Panorâmica" é a segunda opção de Saída local, com a dica "2 ou mais projetores". Cria a saída com `invisible: true`, `projection: createProjection()`, bounds iguais a `canvas` e um estilo com `outputResolutionAsRatio: true` e `fontSizeRatio` igual a `Math.round(100 * (1920 * canvas.height) / (1080 * canvas.width))`, 54 na referência. Sem isso o FreeShow amplia a letra pela largura e corta a base do texto (visto no CP0). Mudar o tamanho da tela virtual recalcula o valor, a menos que o usuário o tenha alterado.
- [x] **Step 4: Montar as etapas e a tela 03.** O conteúdo usa a largura toda, com 30 px de margem. Mudar sobreposição ou arranjo chama `applyLayout` e atualiza `bounds`. Problemas de `validateProjection` aparecem no campo da tela afetada. Os de `blockingIssues` desabilitam "Ligar projetores"; `mixed_refresh` só avisa. Escolher a tela chama `setScreen`. As etapas Geometria, Mesclagem e Verificação aparecem desabilitadas até o CP2 e o CP3.
- [x] **Step 5: Tamanho por projetor (tela 03b).** A chave "Ajustar cada projetor" mostra "Início" e "Largura" em cada linha, ligados a `setRegion`. A sobreposição passa a ser só leitura, calculada por `physicalOverlap`. Desligar a chave chama `applyLayout` e pede confirmação se houver ajuste manual.
- [x] **Step 6: Ligar com confirmação (tela 09).** "Manter" confirma. "Voltar agora", fechar ou esperar 15 s reverte para o que havia antes: a configuração anterior, se estava ligada, ou desligada. Vale para "Ligar projetores" e para trocar a tela de um projetor com a saída ligada. O botão da barra superior liga direto, sem pergunta, porque é usado durante o culto.
- [x] **Step 7: Verificar.** Run: `npm run test:unit && npm run test:svelte && npm run test:format`. Expected: PASS.
- [x] **Step 8: Commit** `feat(projection): create and place projectors`

**➡ CHECKPOINT 1:** nos dois projetores, abrir um vídeo com movimento horizontal e um slide. A imagem é contínua e a sobreposição aparece mais clara, porque ainda não há mesclagem.

---

## Pendências que vieram do CP1, do CP2 e do CP3

Encontradas nas revisões e deixadas de propósito para a tarefa que mexe no mesmo ponto.

| Tarefa | Pendência |
|---|---|
| 12, feito | O bloqueio de WebGL do Chromium é desligado ao abrir o app, só para quem tem uma saída panorâmica salva (`keepProjectorsAfterFailures`, em `gpu.ts`). Antes, duas falhas da placa de vídeo em 2 minutos deixavam os projetores pretos por até 2 minutos. Uma terceira falha seguida fecha o app no Mac, como já fechava: é um limite do Chromium. O bloqueio também servia de pausa: se for o próprio desenho dos projetores que derruba a placa, a terceira falha agora pode chegar mais cedo. Vale a partir da segunda vez que o app abre com a saída salva |
| 12, feito | `show` confere se há textura compartilhada. Sem ela, não liga e diz o motivo. Se ela se perde com os projetores ligados, eles ficam no lugar, sem imagem, e o operador recebe um aviso: a área de trabalho só aparece com "Desativar projeção". A interface acompanha o estado da placa enquanto o app está aberto (`gpu-info-update`), porque ele pode chegar depois da primeira pergunta |
| 12, feito | Teste automático com duas saídas panorâmicas iguais e um padrão de teste em só uma |
| Antes do CP4 | Na medida do Mac mini, olhar a queda de 60 para cerca de 59,5 quadros por segundo depois de 40 s. Acontece também sem ajuste de geometria |

## Correções do teste do CP3

Encontradas no teste com dois monitores de resoluções diferentes. Valem para todas as saídas, não só para a panorâmica.

| O que aparecia | Causa | Correção |
|---|---|---|
| Depois de parar, uma tela seguia com o conteúdo do preview | Uma saída excluída enquanto estava ligada não era fechada, e nenhum botão a alcançava | `closeDeletedOutputs`. O botão fica ligado enquanto qualquer tela estiver ligada (`keepDisplayButton`) |
| Uma saída larga aparecia em uma tela só | O macOS desenha uma janela em uma única tela ("Monitores têm Spaces separados", ligado de fábrica) | `outputSpan.ts`: a saída é desenhada uma vez, e cada tela ganha uma janela com a sua parte |
| Em uma saída larga, a imagem saía do lugar e passava da borda de baixo | `Zoomed.svelte` calculava as margens para uma largura de 1920 px | `cropping.ts`, com o tamanho real da janela |

Limites conhecidos da saída larga no macOS: em telas Retina a imagem fica um pouco menos nítida, não há interação com o mouse, e uma saída maior que a sua tela agora aparece também na tela ao lado. Sem aceleração de vídeo, ela continua em uma tela só.

Pedido novo: "Parar apresentação" deixa só o fundo do estilo nas telas, com o conteúdo no preview. "Desativar projeção" mostra o desktop. Ver `presentation.ts` e `OutputStandby.svelte`.

Melhoria depois do CP3.1: com tudo desligado, o mesmo botão vira "Ativar projeção" e liga as telas só com o fundo (`turnOnOutputs`). As janelas abrem meio segundo depois do clique: antes disso, as páginas escondidas desenham o fundo, para o conteúdo não aparecer por um instante.

Correção depois do teste do CP3.2: com uma **imagem** de fundo no estilo, um vídeo apresentado ficava escondido atrás dela, e só o preview o mostrava. O defeito já vinha do FreeShow: o vídeo (ou a entrada ao vivo) é composto por baixo da página, e a imagem é desenhada na página. Agora, quando a página desenha algo atrás do fundo, ela desenha também o vídeo (`drawnBehind` em `mediaLayers.ts`). Em 3840 × 1080 a 60 qps não houve perda, medido no Mac de desenvolvimento; falta medir no Mac mini.

## CP2: emenda invisível

### Task 6: Matemática e shader da mesclagem

**Files:**
- Create: `src/types/projectionMath.ts`
- Modify: `src/frontend/components/output/projection/ProjectionRenderer.ts`
- Test: `src/types/projectionMath.test.ts`, `config/testing/outputs/projection.test.ts`

**Interfaces:**
- Produces:

```ts
export function blendWeight(curve: BlendCurve, t: number): number // t: 0 onde o projetor já está apagado, 1 onde está inteiro; fora disso, limita
export function blendSignal(curve: BlendCurve, t: number, gamma: number): number // blendWeight ** (1 / gamma)
export function projectorWeight(config: ProjectionConfig, index: number, position: number): number // px na tela virtual, no eixo do arranjo
export function outputLevel(signal: number, black: number): number // black + (1 - black) * signal
```

- [x] **Step 1: Testes que falham**

```ts
it("as duas metades somam 100% de luz em qualquer ponto", () => {
    for (const curve of ["cosine", "linear", "smooth"] as const)
        for (const gamma of [1.8, 2.2, 2.6])
            for (let i = 0; i <= 100; i++) {
                const t = i / 100
                const light = blendSignal(curve, t, gamma) ** gamma + blendSignal(curve, 1 - t, gamma) ** gamma
                expect(light).toBeCloseTo(1, 6)
            }
})
it("valores de referência com gama 2,2", () => {
    expect(blendSignal("cosine", 0.25, 2.2)).toBeCloseTo(0.4176, 4)
    expect(blendSignal("cosine", 0.5, 2.2)).toBeCloseTo(0.7297, 4)
})
it("cortes desiguais também somam 100%", () => {
    const p = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
    for (let x = 1632; x <= 1920; x++) expect(projectorWeight(p, 0, x) + projectorWeight(p, 1, x)).toBeCloseTo(1, 9)
    expect(projectorWeight(p, 0, 1840)).toBe(0)
    expect(projectorWeight(p, 1, 1680)).toBe(0)
})
it("preto só levanta o piso", () => {
    expect(outputLevel(0, 0.03)).toBeCloseTo(0.03)
    expect(outputLevel(1, 0.03)).toBe(1)
})
```

- [x] **Step 2: Rodar, ver falhar, implementar, ver passar.** Run: `npx vitest run --config config/testing/vitest.config.ts src/types/projectionMath.test.ts`
- [x] **Step 3: Teste de pixel que falha.** Tela branca, `blackLevel: 0`. Em P1, ler x = 1632 + 72, 1632 + 144 e 1632 + 216. Esperado: 237, 186 e 106, com tolerância de 2. Repetir com a emenda de 1680 a 1840:

| Janela | x local | Esperado |
|---|---|---|
| P1 | 1660, 1760, 1860 | 255, 186, 0 |
| P2 | 28, 128, 228 | 0, 186, 255 |

Com `blackLevel: 0.03` e tela preta, P1 lê 8 em x = 100 e 0 em x = 1860. A parte apagada continua dentro da sobreposição física, onde os dois projetores já somam luz residual.
- [x] **Step 4: Implementar no shader.** Calcular o peso como `projectorWeight`, pela posição na tela virtual em relação ao início e ao fim da emenda, e só então aplicar a gama. Depois ganho, brilho e, por último, preto, que usa `physicalOverlap` e não a emenda. As fórmulas em GLSL repetem as de `projectionMath.ts`, com um comentário em cada arquivo apontando para o outro.
- [x] **Step 5: Teste de recuperação.** Chamar `WEBGL_lose_context.loseContext()` na janela de P1 e, dois frames depois, repetir a leitura de x = 100. Esperado: branco.
- [x] **Step 6: Rodar e ver passar.** Run: `npm run build && npx playwright test --config config/testing/outputs/playwright.config.ts projection`
- [x] **Step 7: Commit** `feat(projection): gamma-correct edge blending`

### Task 7: Etapa Mesclagem (tela 06)

**Files:**
- Create: `src/frontend/components/settings/projection/ProjectionBlend.svelte`, `BlendChart.svelte`

**Interfaces:**
- Consumes: `projectorWeight` para o gráfico; `setSeam` e `seamCuts`; `SET_VALUE` com a chave `projection` para ajuste ao vivo

- [x] **Step 1: Montar a tela.** "Início" e "Fim" por emenda, em campo e em duas alças sobre a imagem ampliada; setas movem 1 px, com Shift 10 px. Mostrar o corte de cada projetor em px. "Redefinir" volta à sobreposição inteira. Com três ou mais projetores, um seletor escolhe a emenda. Faixas: gama 1,0 a 3,0 (passo 0,05), preto 0 a 20%, brilho 50 a 100%. "Ver sem mesclagem" vale só enquanto pressionado e nunca é salvo.
- [x] **Step 2: Ajuste ao vivo.** Arrastar envia no máximo uma atualização por frame e não recria janelas.
- [x] **Step 3: Orientação correta.** Texto da dica: "Emenda clara: diminua o gama. Emenda escura: aumente."
- [x] **Step 4: Verificar.** Run: `npm run test:svelte && npm run test:format`. Expected: PASS.
- [x] **Step 5: Commit** `feat(projection): blending controls`

**➡ CHECKPOINT 2:** na parede, com branco, cinza 50% e preto. Repetir com cortes desiguais, por exemplo 1680 a 1840. Fotografar com exposição travada. A imagem precisa estar alinhada fisicamente neste ponto.

Estado em 30/12/2026: código e testes automáticos prontos, app de teste gerado. A conferência na parede ainda não foi feita. A pedido do usuário, o CP3 começa sem esperar por ela; se a emenda aparecer na parede, a correção passa na frente.

---

## CP3: geometria e verificação

### Task 8: Cantos e malha

**Files:**
- Modify: `src/frontend/components/output/projection/ProjectionRenderer.ts`
- Create: `src/types/projectionGeometry.ts`, `src/frontend/components/settings/projection/ProjectionGeometry.svelte`, `GeometryEditor.svelte`
- Test: `src/types/projectionGeometry.test.ts`

**Interfaces:**
- Produces:

```ts
export type Homography = [number, number, number, number, number, number, number, number]
export function solveHomography(corners: Corners): Homography | null // null: cantos cruzados ou área nula
export function projectPoint(h: Homography, u: number, v: number): Point
export function buildMesh(projector: ProjectorConfig, cols?: number, rows?: number): Float32Array // x, y, u, v por vértice; padrão 64 × 40
```

- [x] **Step 1: Testes que falham**

```ts
it("leva cada canto ao lugar exato", () => {
    const c: Corners = [{ x: 0.1, y: 0 }, { x: 0.9, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
    const h = solveHomography(c)!
    expect(projectPoint(h, 1, 0).x).toBeCloseTo(0.9, 9)
    // perspectiva real: o centro sobe; interpolação simples daria 0,5
    expect(projectPoint(h, 0.5, 0.5).y).toBeCloseTo(0.4444, 4)
})
it("recusa cantos cruzados", () => {
    expect(solveHomography([{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toBeNull()
})
it("malha sem ajuste é a identidade", () => {
    const m = buildMesh(createProjection().projectors[0])
    expect(m.length).toBe(65 * 41 * 4)
    expect([...m.slice(0, 2)]).toEqual([0, 0])
    expect([...m.slice(-4, -2)]).toEqual([1, 1])
})
it("um ponto da malha move só a vizinhança", () => {
    // malha 5 × 5, desloca o ponto (3, 1) em y 0,02: o vértice em (0,75; 0,25) muda, o de (0; 1) não
})
```

- [x] **Step 2: Rodar, ver falhar, implementar, ver passar.** Com 64 × 40 células, o erro frente à homografia exata fica abaixo de 0,1 px no caso de teste, e cada ponto de uma malha de 9 × 9 cai em um vértice.
- [x] **Step 3: Desenhar a malha.** `gl.TRIANGLES` com índice `Uint16`. Recalcular só quando a geometria mudar. Filtro `LINEAR` com ajuste, `NEAREST` sem ajuste e em escala 1:1.
- [x] **Step 4: Montar as telas 04 e 05.** Setas movem 1 px, com Shift 10 px. Cantos inválidos não são aplicados: a alça volta ao último valor válido. Trocar o tamanho da malha preserva a forma por reamostragem.
- [x] **Step 5: Rodar tudo.** Run: `npm run test:unit && npm run build && npx playwright test --config config/testing/outputs/playwright.config.ts projection`. Expected: PASS, inclusive os pixels da Tarefa 6.
- [x] **Step 6: Commit** `feat(projection): corner and mesh warping`

### Task 9: Padrões de teste e roteiro (telas 07 e 08)

**Files:**
- Create: `src/frontend/components/output/projection/ProjectionPattern.svelte`, `src/frontend/components/settings/projection/ProjectionVerify.svelte`
- Modify: `src/frontend/MainOutput.svelte`, `ProjectionRenderer.ts`, `ProjectionPanel.svelte`

**Interfaces:**
- Produces: `type ProjectionPatternId = "grid" | "white" | "gray" | "black" | "ramp" | "motion"`, enviado em `PROJECTION` como `pattern?: ProjectionPatternId`

- [x] **Step 1: Desenhar os padrões.** A grade sai no shader, porque a cor muda por projetor: P1 ciano puro `#00FFFF`, P2 vermelho puro `#FF0000`. As cores da interface (`#1FB6D9` e `#E04926`) somariam um cinza rosado na parede. No meio de cada sobreposição, os dois projetores desenham também uma cruz de 9 px: as linhas se repetem a cada 120 px, e sem a cruz um projetor um quadrado fora do lugar pareceria certo. Os outros cinco são desenhados na composição, para passar pelo mesmo caminho do conteúdo. A barra em movimento só testa a sincronia assim.
- [x] **Step 2: Avisar que está no ar.** O painel mostra "Padrão de teste no ar" e "Parar padrão". O padrão nunca é salvo e sai ao fechar as configurações, desligar a saída ou reabrir o app.
- [x] **Step 3: Teste.** Com `pattern: "white"`, a janela de P1 lê 255 em x = 100. Depois de desligar e ligar a saída, volta a mostrar o conteúdo.
- [x] **Step 4: Commit** `feat(projection): test patterns and checklist`

**➡ CHECKPOINT 3:** seguir o roteiro da tela 07 na parede, os cinco itens.

---

## CP4: pronto para um culto

### Task 10: Saídas salvas e calibração por local (tela 10)

O pedido cresceu durante o CP4: guardar a configuração de **qualquer** saída, fechar, abrir outra e excluir a guardada, o que o FreeShow original não tem. Por isso existe uma lista só. Um **local** é uma saída panorâmica salva.

**Files:** `src/types/savedOutputs.ts` (regras puras, com testes), `src/frontend/components/helpers/savedOutputs.ts`, `src/frontend/components/main/popups/SavedOutputs.svelte`, botão no título em `Settings.svelte`. A lista fica em `savedOutputs`, nas configurações locais, e não é sincronizada pela nuvem.

```ts
export type SavedOutput = { id: string; outputId?: string; updatedAt: number; setup: OutputSetup; style?: Styles; audio?: OutputAudio }
export function setupOf(output: Output): OutputSetup // sem o que está no ar
export function isSameSetup(saved: OutputSetup, current: OutputSetup, environment?: ProjectionEnvironment | null): boolean
export function venueFor(current: ProjectionConfig, saved: SavedOutput[], environment: ProjectionEnvironment, mayGrow?: boolean): SavedOutput | null
```

- [x] Salvar, salvar como nova, salvar e fechar, abrir, duplicar e excluir. A cópia leva o estilo junto, na última versão dele, para o caso de ser excluído depois. Uma saída de rede leva também as ligações de áudio.
- [x] Uma saída fechada volta com o mesmo id: o que estava ligado a ela continua valendo.
- [x] Abrir um local numa aba panorâmica troca o que está nela. As outras saídas abrem em aba própria.
- [x] Salvar e fechar uma saída ligada ou transmitindo pergunta antes.
- [x] Dois locais podem usar o mesmo estilo com telas virtuais de tamanhos diferentes: o tamanho do texto segue o que está aberto, a não ser que tenha sido escolhido à mão.
- [x] Reconhecer o local pelas telas: só sem imagem na parede, com tudo salvo e um único local compatível. Nos outros casos, só avisa. Se a projeção estava esperando pelos projetores, o local reconhecido já abre ligado. Um local aberto assim, e ainda desligado, dá lugar a outro com mais projetores, porque eles não ligam todos ao mesmo tempo. Com imagem na parede, só avisa.
- [x] Perguntar antes de perder ajustes: cortes da emenda, início e tamanho de cada projetor, cantos e malha.
- [x] Uma validação só para valores salvos: `validProjection`.
- [x] O Enter que abre uma pergunta não responde mais "Sim" a ela. Valia para qualquer popup do FreeShow.

### Task 11: Desconexão e retorno (tela 11)

**Files:** `src/types/projectionDisplays.ts` (regras puras, com testes), `src/electron/output/helpers/ProjectionWindows.ts`, `ProjectionControl.ts`, `src/frontend/components/helpers/projectionRecovery.ts`, `LossBanner.svelte`.

- [x] O id de uma tela só vale junto com o nome, e só para telas vistas desde que o FreeShow abriu. Fora isso, telas iguais são achadas pela ordem em que estavam, quando todas estão ligadas; faltando alguma, por lugar, id, nome e tamanho. A tela do operador só é usada quando não há dúvida.
- [x] Dois projetores iguais, ligados um de cada vez: o sistema pode pôr o primeiro no lugar do outro, e com um só não há como saber. Até todos terem ligado juntos uma vez, quem é quem é um palpite (`screen.found`), conferido de novo a cada projetor que liga. Por isso, o lugar salvo só muda com todos ligados, e a escolha feita à mão vale mais do que o palpite. Ela pode ser feita com a projeção ligada, com a pergunta de sempre.
- [x] Um projetor sem tela não impede os outros de ligar nem de receber ajustes. Quando a tela volta, ele liga sozinho e sem pergunta.
- [x] Sem nenhuma tela, a projeção espera. "Reconectar sozinho" desliga esse comportamento, e "Tentar de novo" faz o mesmo à mão.
- [x] "Se um projetor cair": manter a metade que funciona, ou a imagem inteira no único que sobrou.
- [x] Escolher para um projetor a tela de outro troca as duas.
- [ ] **Teste físico.** Puxar o cabo HDMI três vezes durante um vídeo. P1 não pisca e P2 volta sozinho.

**➡ CHECKPOINT 4:** um voluntário calibra do zero só com o app. Depois, ensaio de duas horas com os slides e vídeos de um culto real.

---

## CP5: além do Mac mini

### Task 12: Mais projetores, outros sistemas e regressão

**Files:**
- Create: `config/testing/outputs/projectionComputers.test.ts`, `src/frontend/components/settings/projection/ProjectionNotice.svelte`
- Modify: `ProjectionScreens.svelte`, `ProjectionWindows.ts`, `ProjectionControl.ts`, `projectionTargets.ts`, `OutputLifecycle.ts`, `src/electron/utils/gpu.ts`, `src/types/Projection.ts`

**Interfaces:**
- `ProjectionEnvironment` ganhou `maxDisplays?: number` e `cannotDraw?: "acceleration" | "graphics"`.
- `displayShortage(config, environment): { needed: number; connected: number } | null`, em `src/types/Projection.ts`.

- [x] **Step 1: Três projetores e coluna.** Repetir os testes de pixel com 5184 × 1080 e 1920 × 1998. O projetor do meio mescla dos dois lados, cada um com seu início e fim.
- [x] **Step 2: Aviso de limite.** Só aparece quando o número de projetores, mais a tela do operador, passa do número de telas conectadas. O texto fixo "3 telas" vale só para o M4 básico.
  Uma tela escolhida que está desligada não conta como falta: dela já cuida o aviso de projetor sem tela.
- [ ] **Step 3: Windows e Linux.** (Linux sem placa de vídeo: feito. Linux com placa e Windows: falta um computador) Rodar `npm run test:outputs` em cada um, com telas em escalas diferentes. Sem textura compartilhada, "Ligar projetores" fica desabilitado e explica o motivo.
  - Feito num contêiner Linux (arm64, X11, três telas virtuais, sem placa de vídeo): o app abre, vê as três telas, diz por que os projetores não ligam, e uma saída comum aparece certa na segunda tela, também com escala de 200%. Os testes que usam OMT ou a placa de vídeo não rodam ali, e falham do mesmo jeito na versão anterior.
  - Numa sessão Wayland, quem escolhe o lugar da janela é o sistema. A etapa Telas avisa e diz como abrir em X11.
  - No Windows, com escala de 175% ou 225%, o tamanho da tela em pixels pode sair com 1 ou 2 pixels de diferença: o Electron só informa o tamanho arredondado. Com 100, 125, 150, 200 e 300% é exato.
- [x] **Step 4: Regressão.** Comparar `test-output/outputs/history.json` com a base da Tarefa 1. As saídas comuns não podem perder mais de 2% de fps.
  - Duas saídas comuns em 4K60, MacBook Air M4, `ef897ae9` (antes do CP4) contra o código do CP5, 12 medidas de cada, alternadas e com pausas: 56,3 e 55,5 quadros por segundo, 1,4% a menos. Medidas da mesma versão variam de 52 a 59, então a margem (cerca de 3 pontos) é maior que a diferença. Nada do que roda a cada quadro mudou.
- [x] **Step 5: `sharedTexture`,** só se o CP0 tiver mostrado falta de folga. (Não foi preciso: não construído.) Atrás de `FS_PROJECTION_SHARED_TEXTURE=1`, com volta automática ao caminho normal.
- [x] **Step 6: Commit** `feat(projection): multi-projector and platform coverage`

**➡ CHECKPOINT 5:** decidir entre manter o fork ou propor a funcionalidade ao FreeShow original.
