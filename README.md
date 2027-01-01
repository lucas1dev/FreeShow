<p align='center'>
 <a href='https://freeshow.app/'>
  <img src='https://github.com/ChurchApps/FreeShow/assets/17619496/02ac9807-1f47-47fc-b895-b35f857c2b57' width=150 />
 </a>
</p>

<h1 align='center'>
  FreeShow
</h1>

<p align='center'>
  FreeShow is a free software with a user-friendly interface that offers powerful features for creating and editing slideshows. 
</p>

<p align='center'>
  <a href="https://github.com/ChurchApps/freeshow/releases"><img alt="Download" src="https://img.shields.io/github/downloads/ChurchApps/FreeShow/total?style=for-the-badge" /></a>
  &nbsp;
  <a href="https://github.com/ChurchApps/freeshow/blob/main/LICENSE"><img alt="Licence" src="https://img.shields.io/badge/licence-GPL-blue.svg?style=for-the-badge" /></a>
  &nbsp;
  <a href="https://github.com/ChurchApps/FreeShow/"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/ChurchApps/FreeShow?style=for-the-badge" /></a>
</p>
<br />

## About this fork: panoramic projection

> [!NOTE]
> This is an independent, experimental fork of [ChurchApps/FreeShow](https://github.com/ChurchApps/FreeShow). It is not an official version. For the stable app, go to [freeshow.app](https://freeshow.app/).

This fork adds a way to use 2 to 4 projectors as **one wide screen**, with the overlap between them blended by software (edge blending), so no video processor is needed.

<img alt="Verification step, with the alignment grid on both projectors" src="docs/panoramic-projection.png" />

**What was added**

A new "Panoramic" output type, set up in four steps:

| Step | What it does |
| --- | --- |
| Screens | Projectors side by side or one above the other, with the overlap, start and size of each one |
| Geometry | 4 corners per projector, and a mesh for curved or uneven walls |
| Blending | Start and end of the seam, curve, gamma, black level and brightness per projector |
| Verification | Test patterns (grid, white, gray, black, ramp, motion) and a checklist to follow at the wall |

- The content is rendered once and each projector shows its part, so video and text stay in sync.
- When the projectors are turned on, the app asks if the image appeared. Without an answer in 15 seconds, it goes back to the previous settings.
- If a projector disconnects, the other ones keep their picture, or the last one can show the whole picture. When it is back, it turns on by itself with the same calibration.
- The calibration of each venue can be saved. FreeShow can recognize the venue by the connected screens and open the right one.
- The Screens step says when screens are missing, or why the computer cannot turn on the projectors.

**What changed for every output**

- Any output can be saved with its settings and style, closed, opened again later, duplicated and deleted, in "Saved outputs".
- "Stop presenting" now keeps the style's background on the screens, instead of showing the desktop. The preview keeps its content.
- A new power button turns the projection on with only the style's background, before anything is presented. The same button turns it off and shows the desktop.
- A video or a live input now appears over the background image of the style. In some outputs it was hidden behind the image, and only the preview showed it.
- On macOS, an output wider than one display now appears on all the displays it covers.
- Slides are centered in outputs wider than 1920 px.
- Deleting an output that is on now closes its window.

**Status**

- [x] Panoramic output, blending, geometry and test patterns
- [x] Saved outputs, with the calibration of each venue
- [x] Recovery when a projector disconnects (tested only by simulating it)
- [x] Automated tests, also with three projectors side by side and with one above the other (simulated in windows)
- [x] Manual test on macOS with two real projectors, for about an hour, before saved outputs and recovery were added
- [ ] Unplugging a real HDMI cable during a video
- [ ] Three or more real projectors
- [ ] Linux with a graphics card. Without one, the app runs, and it says why the projectors cannot turn on
- [ ] Windows (not tested yet)

It is not ready for a live event yet: the latest changes still have to be tested with real projectors.

**Code**

The code is on the [`feat/panoramic-projection`](https://github.com/lucas1dev/FreeShow/tree/feat/panoramic-projection) branch ([see all the changes](https://github.com/lucas1dev/FreeShow/compare/main...feat/panoramic-projection)). The `main` branch is the original FreeShow plus this note. There is no installer to download yet. To run it from the source, install what [Help the development](#help-the-development) lists, then:

```sh
git clone -b feat/panoramic-projection https://github.com/lucas1dev/FreeShow.git
cd FreeShow
npm install
npm start
```

The [design](https://github.com/lucas1dev/FreeShow/blob/feat/panoramic-projection/docs/superpowers/specs/2026-12-30-panoramic-projection-design.md) and the [plan, with the open points](https://github.com/lucas1dev/FreeShow/blob/feat/panoramic-projection/docs/superpowers/plans/2026-12-30-panoramic-projection.md), are in Portuguese.

<details>
<summary><b>Em português</b></summary>

<br />

Este é um fork independente e experimental do [FreeShow](https://github.com/ChurchApps/FreeShow). Não é uma versão oficial. Para usar o app estável, acesse [freeshow.app](https://freeshow.app/).

Ele permite usar de 2 a 4 projetores como **uma única tela larga**, com a emenda entre eles mesclada por software (edge blending), sem precisar de um processador de vídeo.

**O que foi adicionado**

Um novo tipo de saída, "Panorâmica", configurado em quatro etapas:

| Etapa | O que faz |
| --- | --- |
| Telas | Projetores lado a lado ou um acima do outro, com a sobreposição, o início e o tamanho de cada um |
| Geometria | 4 cantos por projetor e uma malha para paredes curvas ou irregulares |
| Mesclagem | Início e fim da emenda, curva, gama, nível de preto e brilho por projetor |
| Verificação | Padrões de teste (grade, branco, cinza, preto, rampa, movimento) e um roteiro para conferir na parede |

- O conteúdo é desenhado uma vez e cada projetor mostra a sua parte. Assim, vídeo e texto ficam sincronizados.
- Ao ligar os projetores, o app pergunta se a imagem apareceu. Sem resposta em 15 segundos, ele volta para a configuração anterior.
- Se um projetor desconecta, os outros continuam com a imagem, ou o último que sobrou pode mostrar a imagem inteira. Quando ele volta, liga sozinho com a mesma calibração.
- A calibração de cada local pode ser salva. O FreeShow pode reconhecer o local pelas telas conectadas e abrir a certa.
- A etapa Telas avisa quando faltam telas, ou por que o computador não consegue ligar os projetores.

**O que mudou em todas as saídas**

- Qualquer saída pode ser salva com as configurações e o estilo, fechada, aberta de novo depois, duplicada e excluída, em "Saídas salvas".
- "Parar apresentação" agora mantém o fundo do estilo nas telas, em vez de mostrar o desktop. O preview continua com o conteúdo.
- Um novo botão liga a projeção só com o fundo do estilo, antes de apresentar qualquer coisa. O mesmo botão desliga a projeção e mostra o desktop.
- Vídeos e entradas ao vivo agora aparecem por cima da imagem de fundo do estilo. Em algumas saídas, eles ficavam escondidos atrás da imagem, e só o preview os mostrava.
- No macOS, uma saída mais larga que um monitor agora aparece em todos os monitores que ela cobre.
- Os slides ficam centralizados em saídas com mais de 1920 px de largura.
- Excluir uma saída ligada agora fecha a janela dela.

**Situação**

- [x] Saída panorâmica, mesclagem, geometria e padrões de teste
- [x] Saídas salvas, com a calibração de cada local
- [x] Retorno quando um projetor desconecta (testado só com simulação)
- [x] Testes automáticos, também com três projetores lado a lado e com um acima do outro (simulados em janelas)
- [x] Teste manual no macOS com dois projetores reais, por cerca de uma hora, antes das saídas salvas e do retorno automático
- [ ] Soltar um cabo HDMI real durante um vídeo
- [ ] Três ou mais projetores reais
- [ ] Linux com placa de vídeo. Sem ela, o app funciona e diz por que os projetores não ligam
- [ ] Windows (ainda sem teste)

Ainda não está pronto para um evento ao vivo: as últimas mudanças precisam ser testadas com projetores reais.

**Código**

O código está na branch [`feat/panoramic-projection`](https://github.com/lucas1dev/FreeShow/tree/feat/panoramic-projection) ([ver todas as mudanças](https://github.com/lucas1dev/FreeShow/compare/main...feat/panoramic-projection)). A branch `main` é o FreeShow original mais esta nota. Ainda não há instalador para baixar. Para rodar a partir do código, instale o que está em [Help the development](#help-the-development) e depois:

```sh
git clone -b feat/panoramic-projection https://github.com/lucas1dev/FreeShow.git
cd FreeShow
npm install
npm start
```

Documentos: o [design](https://github.com/lucas1dev/FreeShow/blob/feat/panoramic-projection/docs/superpowers/specs/2026-12-30-panoramic-projection-design.md) e o [plano, com as pendências](https://github.com/lucas1dev/FreeShow/blob/feat/panoramic-projection/docs/superpowers/plans/2026-12-30-panoramic-projection.md).

</details>

---

## Get Started Using FreeShow

[![](https://markdown-videos.vercel.app/youtube/9_1lUNcrU1w)](https://youtu.be/9_1lUNcrU1w)

## Preview

<div style="display: flex;gap: 10px;">
    <img style="width: 49%;" src="https://github.com/ChurchApps/FreeShow/assets/1447203/0e5e832d-9bb8-4c64-98cc-04f0ce3f966e">
    <img style="width: 49%;" src="https://github.com/ChurchApps/FreeShow/assets/1447203/c1d71b2f-d873-4125-9f04-339e234e55f9">
</div>
<div style="display: flex;gap: 10px;margin-top: 10px;">
    <img style="width: 49%;" src="https://github.com/ChurchApps/FreeShow/assets/1447203/39c344fd-5c22-4019-9cae-c6307364d580">
    <img style="width: 49%;" src="https://github.com/ChurchApps/FreeShow/assets/1447203/b1275bfc-e966-4813-962e-a7350ba6a84a">
</div>

## Short description

FreeShow is a free and open-source presentation program that makes it easy to show text on a big screen. It supports stage display, remote control, media, and many other advanced features. It is open-sourced meaning anyone can contribute.

FreeShow exists because the creator found that other similar programs were either expensive or complex to use. He wanted to create a program that is easy to use and affordable for everyone, from small churches to large venues. FreeShow is now used by people all over the world.

## Support Us

The only reason this program is free is because of the generous support from users. If you want to support us to keep this free, please head over to [ChurchApps](https://churchapps.org/partner) or [sponsor us on GitHub](https://github.com/sponsors/ChurchApps/). Thank you so much!

## Join the Community

We have a great community for end-users on [Facebook](https://www.facebook.com/groups/freeshowapp). It's a good way to ask questions, get tips and follow new updates. Come join us!

## Report an issue or request a feature

If you notice a bug, or need a feature. Please create an [issue on GitHub](https://github.com/ChurchApps/freeshow/issues).

## Give feedback

Feedback is welcome! Please [open a discussion here](https://github.com/orgs/ChurchApps/discussions/categories/freeshow) or send a mail to [dev@freeshow.app](mailto:dev@freeshow.app).

## Help translate

Head over to [FreeShow on Transifex](https://app.transifex.com/nettbiter/freeshow/) to request a language.

## Help the development

You are welcome to contribute to the code!

1. Clone the code in this repo
2. Install [Node.js](https://nodejs.org/en/download/)
3. Install [Python 3.12](https://www.python.org/downloads/), and the [`setuptools`](https://pypi.org/project/setuptools/) package
4. On Windows, download [Visual Studio](https://visualstudio.microsoft.com/downloads/) and install "Desktop development with C++", also select the "Windows 10 SDK"
5. On Debian/Ubuntu, install the native build dependencies: `sudo apt-get install build-essential pkg-config libfontconfig1-dev libudev-dev libusb-1.0-0-dev`
6. In the terminal, run: `npm install`
7. To start the app, run: `npm start`

## Join us on Slack

If you would like to get involved contributing in any way, head over to our [Slack Channel](https://join.slack.com/t/livechurchsolutions/shared_invite/zt-i88etpo5-ZZhYsQwQLVclW12DKtVflg) and introduce yourself. We'd love to hear from you.
