# Projeção panorâmica no FreeShow: validação e design

Status: design aprovado em 2026-12-30. Implementação na branch `feat/panoramic-projection`.

Protótipo: [Figma, página "1 · Protótipo"](https://www.figma.com/design/AHxhvW07hrtWMhzOU7Rm1w/FreeShow?node-id=0-1)

## Intenção

Usar dois ou mais projetores como uma única tela larga, com a emenda invisível, sem comprar um processador de vídeo. O primeiro alvo é um Mac mini M4 com dois Optoma ZH521.

**Metas**

- Uma imagem contínua de 3552 × 1080 px em dois projetores, com vídeo e letras sincronizados.
- Calibração feita por um voluntário, em quatro etapas, com critério claro de "pronto".
- Um culto nunca depende de lembrar um ajuste: a calibração volta sozinha ao abrir o app.

**Fora do escopo desta versão**

- Grades 2 × 2. O arranjo é uma linha ou uma coluna, com 2 ou mais projetores.
- Calibração automática por câmera.
- Máscaras desenhadas à mão e cor por zona.
- Sincronia por hardware (genlock).

**O que tornaria o projeto um fracasso, mesmo funcionando**

- A saída normal do FreeShow ficar mais lenta ou menos estável para quem não usa projeção panorâmica.
- O operador ficar sem controle porque uma calibração errada cobriu a tela dele.

## Validação da conversa original

### Confirmado

| Afirmação | Resultado |
|---|---|
| Tela virtual de 3552 × 1080, sobreposição de 288 px | Correto: 1920 × 2 − 288 = 3552. São 15% de sobreposição, dentro da faixa de 10 a 20% recomendada pela [Dataton](https://docs.dataton.com/watchout-7-new/watchout/displays-and-outputs/edge-blending.html). |
| Recortes: P1 de 0 a 1920, P2 de 1632 a 3552 | Correto. |
| O blending precisa ser por software | Correto. A [página do ZH521](https://www.optomausa.com/product/zh521) não lista edge blending. Lista keystone de ±30°, ajuste de quatro cantos e zoom de 1,3×, e informa que não há lens shift. |
| O Mac mini M4 atende dois projetores | Correto quanto a telas: até três ao mesmo tempo, segundo a [Apple](https://www.apple.com/sg/mac-mini/specs/). Dois projetores mais o monitor do operador já usam as três. Desempenho ainda não foi medido. |
| WebGL é o caminho certo | Correto. O FreeShow já desenha frames em WebGL na janela de saída. |

### Errado ou incompleto

| Afirmação | Problema |
|---|---|
| Curva cosseno pura no shader | Escurece o meio da emenda em **56%** num projetor com gama 2,2. A curva precisa ser elevada a 1/gama ([Paul Bourke](https://paulbourke.net/miscellaneous/edgeblend/index.html)). |
| O FreeShow não tem edge blending | Tem: `Output.blending`, uma máscara CSS (`getBlending()` em `src/frontend/components/helpers/output.ts:2123`). É linear e sem gama. No padrão de 50%, a emenda fica até **22% mais clara**. |
| É preciso criar um renderizador do zero | Metade já existe: `OutputPresenter`, `FrameServer` e `StreamCanvasRenderer` renderizam uma vez e desenham em outra janela. |
| "Tudo na GPU" | O caminho atual copia o frame da GPU para a memória e de volta. São cerca de 1,84 GB/s para duas janelas em 3552 × 1080 a 60 fps. Pode bastar, mas precisa ser medido antes de tudo. |
| Suporte a 3 ou mais projetores | O software suporta. O Mac mini M4 não: o limite é de três telas, contando a do operador. |

### Faltava na conversa

- **Compensação de preto.** Projetor não faz preto absoluto. Na emenda, a luz residual dos dois se soma e aparece como faixa em cena escura.
- **As letras caem na emenda.** O centro da tela virtual é x = 1776, dentro da faixa 1632–1920. Todo texto centralizado passa por ela.
- **Uma composição só.** Duas janelas com o próprio `<video>` perdem a sincronia com o tempo.
- **Rede de segurança.** É preciso reverter sozinho se a imagem não aparecer.
- **Um HDMI só no Mac mini.** O segundo projetor usa adaptador USB-C.

Os percentuais vêm de cálculo numérico, não de medição em projetor real. A comparação visual está no Figma, página "2 · Imagem nos projetores".

## Abordagens

| | Como funciona | Ganha | Perde |
|---|---|---|---|
| A. CSS por janela | Cada janela renderiza a página inteira deslocada, com máscara | Pouco código | Vídeos fora de sincronia, sem malha, renderiza em dobro |
| **B. Uma composição, N apresentadores** (recomendada) | Uma saída oculta renderiza 3552 × 1080 uma vez. Cada janela de projetor desenha seu recorte com WebGL | Sincronia de conteúdo, malha, gama, reaproveita o que existe | Cópia GPU → memória → GPU |
| C. B com `sharedTexture` do Electron | Igual a B, sem cópia | Menor custo | API [experimental](https://www.electronjs.org/docs/latest/api/shared-texture); envio para várias janelas não documentado |

Recomendo B. C fica como otimização posterior, atrás de uma flag, se a medição do CP0 pedir.

## Design

### Fluxo do frame

```
Saída "Panorâmica" (invisible, offscreen, 3552×1080)
        │ um frame
        ▼
senderWorker ── FrameServer ──┬─► janela P1 ─ ProjectionRenderer ─► projetor esquerdo
                              └─► janela P2 ─ ProjectionRenderer ─► projetor direito
```

A saída panorâmica é uma saída `invisible` comum. Estilos, slides, NDI e gravação continuam funcionando sobre a imagem inteira. As janelas de projetor são novas, usam o id `<outputId>#<projectorId>` e não entram na lista de saídas.

### Ordem dentro do shader

1. **Geometria.** Uma malha de 64 × 40 células posiciona a imagem. Quatro cantos (homografia) mais deslocamento opcional por ponto.
2. **Amostragem** do recorte da tela virtual, com filtro linear.
3. **Mesclagem:** `sinal = peso^(1/gama)`. O peso usa a posição na tela virtual, não a do projetor, em relação ao início e ao fim da emenda. Assim os dois lados são complementares no mesmo ponto da parede.
4. **Brilho e ganho RGB** por projetor.
5. **Compensação de preto** só fora da sobreposição física, inclusive quando a mesclagem é mais estreita que ela: `saida = preto + (1 − preto) × sinal`.

### Cortes e tamanhos diferentes por projetor

**Corte diferente na mesclagem.** Cada emenda tem um início e um fim, dentro da sobreposição física. O corte de cada projetor é consequência. Com a sobreposição de 1632 a 1920 e a mesclagem de 1680 a 1840, o P1 apaga 80 px no fim e o P2 apaga 48 px no começo. A soma de luz continua em 100%.

Descartei uma largura por projetor. Com 288 px no P1 e 144 px no P2, a emenda fica até 56% mais clara.

**Imagens de tamanhos diferentes na parede.** No modo "Ajustar cada projetor", cada um tem início e largura próprios. Exemplo: P1 de 0 a 2000 e P2 de 1712 a 3552. A altura útil cai para 1034 px, porque segue a imagem menor. O ideal ainda é igualar os tamanhos pelo zoom e pela distância: ampliar no software reduz a nitidez.

### Dados

`Output.projection?: ProjectionConfig`. O campo antigo `blending` não muda. As saídas salvas, de qualquer tipo, ficam numa store nova, `savedOutputs`. Uma calibração por local é uma saída panorâmica salva.

Uso o nome **Local** na interface porque **Perfis** já existe no FreeShow com outro sentido.

### Interface

| Tela no Figma | Decisão |
|---|---|
| 02 Tipo de saída | "Panorâmica" entra no popup existente, em Saída local |
| 03 Telas | Arranjo, sobreposição e qual tela é cada projetor. Avisa quando faltam telas, com o limite do Mac quando ele é conhecido, e quando o computador não consegue ligar os projetores |
| 03b Tamanho por projetor | Início e largura de cada um. A sobreposição passa a ser calculada |
| 04 e 05 Geometria | Quatro cantos primeiro, malha depois. Setas movem 1 px, com Shift 10 px |
| 06 Mesclagem | Início e fim da emenda com alças, corte de cada projetor em px, curva, gama, preto e brilho por projetor |
| 07 e 08 Verificação | Seis padrões de teste e cinco conferências na parede |
| 09 Confirmação | Sem resposta em 15 s, volta à configuração anterior |
| 10 Saídas salvas | Salvar, fechar, abrir, duplicar e excluir qualquer saída. As panorâmicas são reconhecidas pelas telas conectadas |
| 11 Desconectado | Diz o que caiu, o que conferir, e reconecta sozinho |

Barra do topo, para todas as saídas (pedido depois do CP3):

| Botão | O que as telas mostram |
|---|---|
| Ativar projeção | Só o fundo do estilo da saída, sem precisar apresentar antes |
| Apresentar | O conteúdo. Também liga as telas, se estiverem desligadas |
| Parar apresentação | Só o fundo do estilo da saída. O conteúdo continua no preview |
| Desativar projeção | O desktop. É o mesmo botão de "Ativar projeção" |

Se a mesma saída também envia NDI ou transmissão, o fundo vai junto enquanto a apresentação está parada.

Cores: P1 ciano e P2 vermelho. São complementares, então onde as grades coincidem na parede a linha fica branca. Uma cruz grossa no meio de cada sobreposição confirma que não é o quadrado vizinho.

### Falhas

| Situação | Comportamento |
|---|---|
| Projetor desconecta | O outro mantém sua metade (padrão) ou passa a mostrar a imagem inteira reduzida |
| Projetor volta | A janela reabre na tela certa, com a mesma calibração |
| Confirmação sem resposta | Volta à configuração anterior em 15 s |
| GPU reinicia | A janela reconstrói o WebGL no frame seguinte, também depois de duas falhas seguidas |
| GPU indisponível | "Ligar projetores" fica desabilitado e diz o motivo. Se ela se perde durante a projeção, as janelas continuam nas telas, sem imagem, e o operador recebe um aviso para reiniciar. No Mac, o sistema fecha o app na terceira falha seguida, e aí a área de trabalho aparece |
| Sem textura compartilhada | A panorâmica não liga e explica o motivo |
| Tela do operador escolhida como projetor | Bloqueado, com aviso |
| Projetores sem sobreposição | "Ligar projetores" fica desabilitado e o aviso aponta o projetor |

## Decisões

Design aprovado em 2026-12-30.

1. **Fork do FreeShow.** A licença é GPL v3, então distribuir o fork exige publicar o código. Fork criado: `lucas1dev/FreeShow` (`origin`). O projeto original é o `upstream`.
2. **Geometria avançada incluída** (cantos e malha), depois que a mesclagem estiver funcionando.
3. **macOS primeiro**, Windows e Linux em seguida.
4. **Correção de geometria só no software.** O keystone do projetor fica em 0 para não perder nitidez duas vezes.
5. **Letras centralizadas na tela inteira,** como no protótipo. Elas passam pela emenda. Repetir o texto em cada projetor mudaria o motor de slides e fica fora do escopo.

## Em aberto

1. **Upstream:** o FreeShow evolui rápido. Propor a funcionalidade ao projeto original evitaria manter um fork, mas a decisão deles não está sob nosso controle.
