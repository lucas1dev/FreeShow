# CP0: medições

**Situação:** o caminho funciona no MacBook Air M4. A medida no Mac mini ficou pendente, por falta de acesso, e passa a ser obrigatória antes do uso em culto (CP4).

## Primeira medida, no MacBook Air M4 (30/12/2026)

macOS 27.0.1, com outros programas abertos. Vídeo 1080p60 e letra trocando de slide a cada 5 s. "Quadros novos" conta só quadros com conteúdo diferente do anterior.

| Teste | Tempo | Quadros novos/s (P1, P2) | Mesmo quadro nas duas | Diferença até 16,7 ms |
|---|---|---|---|---|
| Duas janelas a 60 Hz, desenhando na chegada | 20 s | 54,5 e 54,4 | 94% | 99,9% |
| Duas janelas a 60 Hz, com fila | 20 s | 58,9 e 58,9 | 99,9% | 100% |
| Duas janelas a 60 Hz, com fila, segunda vez | 15 s | 59,7 e 59,7 | 99,9% | 100% |
| Monitor a 144 Hz e tela do Mac a 60 Hz, na chegada | 20 s | 67,7 e 47,8 | 69,8% | 99,9% |
| Monitor a 144 Hz e tela do Mac a 60 Hz, com fila | 45 s | 70,0 e 58,4 | 83,3% | 57,5% |

Nas três primeiras linhas as janelas estavam na mesma tela, reduzidas, com o canvas em 1920 × 1080. Duas telas físicas de 60 Hz ainda não foram medidas.

## Comparação com as metas

| Meta | Neste MacBook |
|---|---|
| Frame de 3552 × 1080 com tela Retina | Cumprida |
| Média ≥ 59 quadros/s | No limite: 58,4 a 59,7 a 60 Hz, com fila |
| Diferença ≤ 16,7 ms em 99% | Cumprida com taxas iguais. Não cumprida com 144 e 60 Hz |
| Menos de 1% de quadros perdidos | Não cumprida: 1,2% a 1,6% dos intervalos passam de 25 ms |
| Queda ≤ 2 quadros/s após 30 min | Não medida |

## O que muda no plano

1. **Fila de até 2 quadros em cada janela,** um por atualização da tela. Custa cerca de 11 ms de atraso.
2. **Compor na menor taxa,** não na maior. Com um monitor de 144 Hz ligado, as transições geravam cerca de 90 quadros por segundo e a tela de 60 Hz descartava o excesso.
3. **Avisar quando as taxas diferem.** Os dois projetores devem ficar em 60 Hz.
4. **Tamanho da letra.** Em telas largas o FreeShow amplia a letra pela largura (1,85×) e corta a base do texto em caixas justas. A saída panorâmica nasce com `fontSizeRatio` de 54%.

## Base antes de mudar o código

| Verificação | Resultado no projeto original |
|---|---|
| `test:unit` | 195 passam, 7 falham |
| `test:format` | 48 arquivos fora do padrão |
| `test:svelte` | 201 erros |
| Saída OMT, vídeo 1080p60 | 40,2 quadros novos/s, com o Docker usando quase 4 núcleos. Refazer antes de usar como base |
| Saída OMT, vídeo 4K60 | 42,4 e 42,5 quadros novos/s, na mesma condição |

- **6 das 7 falhas** são do teste de RTMP: o ffmpeg 9.1 recusa a opção `-thread_queue_size` como o app a usa.
- **A outra** (`zip.test.ts`) passa quando roda sozinha.

## App de teste

`FreeShow Panoramica.app` é uma cópia separada, com identificador `app.freeshow.panoramica.teste`, dados em `Documents/FreeShow Panoramica` e sem atualização automática. Para gerar de novo:

1. `npm run prebuild && npm run build && npm run postbuild`
2. `CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --config config/building/electron-builder.spike.yaml --mac dir --arm64 --publish never`
3. `git checkout public/index.html`
4. `codesign --force --deep --sign - "dist/spike/mac-arm64/FreeShow Panoramica.app"`

## Como rodar no Mac mini

Precisa de `ffmpeg` e Node 22 ou 24. Os dois projetores devem estar em 1920 × 1080 a 60 Hz, estendidos, sem espelhar.

1. `npm ci`, com permissão para pacotes do git e scripts de instalação
2. `npm run prebuild && npm run build && npm run postbuild && git checkout public/index.html`
3. `FS_PROJECTION_SPIKE_MODE=queue node config/testing/outputs/projection-spike.mjs 1800`

O resultado sai em `test-output/outputs/projection-spike.json`.
