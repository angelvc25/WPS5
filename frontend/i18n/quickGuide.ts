import type { Language } from './translations';

type Topic = 'welcome' | 'profile' | 'avatar' | 'add' | 'import' | 'accounts' | 'emulator' | 'metadata' | 'sources' | 'overlay' | 'tips' | 'finish';

type Guide = {
  title: string;
  next: string;
  finish: string;
  skip: string;
  pages: [heading: string, route: string, steps: string[], topic: Topic][];
};

export const quickGuide: Record<Language, Guide> = {
  es: {
    title: 'Primeros pasos', next: 'Siguiente', finish: 'Terminar', skip: 'Saltar guía',
    pages: [
      ['Te damos la bienvenida a WPS5', 'Tu primer recorrido', [
        'Usa la cruceta o el joystick para moverte.',
        'Pulsa ✕ para elegir y ○ para volver.',
        'Con el teclado, usa las flechas, Intro y Esc.',
      ], 'welcome'],
      ['Elige tu perfil', 'Selección de usuario  ›  Agregar usuario', [
        'Puedes empezar con Player 1 o ir a la izquierda y pulsar + para crear otro perfil.',
        'Para cambiarle el nombre, resalta el perfil y pulsa Options.',
      ], 'profile'],
      ['Personaliza tu perfil', 'Ajustes  ›  Usuarios y cuentas  ›  Cuenta', [
        'En Editar perfil puedes cambiar tu nombre, foto y portada.',
        'Elige un avatar o busca una imagen en tu equipo con el mando.',
      ], 'avatar'],
      ['Cómo añadir juegos', 'Inicio o Centro de control', [
        'En Inicio, abre el widget «Agregar Juego».',
        'También puedes pulsar Share en el mando o Home en el teclado y elegir la tarjeta «Añadir juego» del Centro de control.',
      ], 'add'],
      ['Selecciona tus juegos', 'Añadir juego  ›  Programas instalados', [
        'Marca los juegos que quieras importar.',
        'Si falta alguno, abre «Explorar archivos» y elige su ejecutable (.exe) o acceso directo (.lnk).',
        'Entra en «Revisar selección» y confirma para añadirlos a la biblioteca.',
      ], 'import'],
      ['Conecta tus cuentas', 'Ajustes  ›  Usuarios y cuentas  ›  Servicios vinculados', [
        'Elige Steam o Epic Games e inicia sesión.',
        'Los juegos instalados aparecerán en la biblioteca y, si el carrusel está vacío, también en Inicio.',
      ], 'accounts'],
      ['Configura un emulador', 'Ajustes  ›  Emulación', [
        'Elige una consola y localiza el ejecutable del emulador.',
        'Añade la carpeta de tus ROM, escanéala y finaliza la configuración para importar los juegos.',
      ], 'emulator'],
      ['Edita los metadatos', 'Inicio  ›  Juego  ›  ⋯', [
        'Selecciona un juego del carrusel y abre los tres puntos (⋯) junto al botón de jugar.',
        'En «Editar Datos», cambia el título, la descripción, la portada, el fondo o el logo.',
        'Elige «Guardar» para aplicar los cambios.',
      ], 'metadata'],
      ['Elige las fuentes de datos', 'Ajustes  ›  Accesibilidad  ›  Sincronización Inteligente', [
        'Elige un campo y pulsa ✕ o Intro para cambiar la fuente. Puedes usar Steam para la descripción y SteamGridDB para la portada.',
        'Elige «Ninguno» para omitir un campo. Tus preferencias se aplicarán al sincronizar los datos del juego.',
      ], 'sources'],
      ['Usa el overlay en partida', 'Ajustes  ›  Accesibilidad  ›  Menú Superpuesto (Overlay)', [
        'Selecciona «Activar Menú Superpuesto» y pulsa ✕ o Intro para encenderlo o apagarlo.',
        'Si lo activas, elige un atajo en «Combinación de Botones». Durante la partida, pulsa esa combinación para abrir o cerrar el menú.',
      ], 'overlay'],
      ['Más guías y consejos', 'Centro de control  ›  Sugerencias destacadas', [
        'Pulsa Share en el mando o Home en el teclado y abre «Sugerencias destacadas».',
        'Elige una guía para aprender a personalizar los widgets, cambiar el fondo o configurar los tráileres.',
      ], 'tips'],
      ['Todo listo para jugar', 'Inicio  ›  Biblioteca', [
        'Al final del carrusel encontrarás la biblioteca.',
        'Usa sus filtros para buscar juegos.',
        'Para repetir este recorrido, abre Ajustes y entra en Guía del usuario.',
      ], 'finish'],
    ],
  },
  en: {
    title: 'Getting started', next: 'Next', finish: 'Finish', skip: 'Skip guide',
    pages: [
      ['Welcome to WPS5', 'A quick tour', [
        'Move with the D-pad or stick.',
        'Press ✕ to select and ○ to go back.',
        'On a keyboard, use the arrow keys, Enter and Esc.',
      ], 'welcome'],
      ['Choose your profile', 'User selection  ›  Add User', [
        'Start with Player 1 or move left and select + to create another profile.',
        'To rename it, highlight the profile and press Options.',
      ], 'profile'],
      ['Make it yours', 'Settings  ›  Users and Accounts  ›  Account', [
        'Open Edit Profile to change your name, picture and cover.',
        'Choose an avatar or browse your computer for an image with your controller.',
      ], 'avatar'],
      ['How to add games', 'Home or Control Center', [
        'Open the Add Game widget on the Home screen.',
        'You can also press Share on your controller or Home on your keyboard and choose the Add Game card in Control Center.',
      ], 'add'],
      ['Select your games', 'Add Game  ›  Installed programs', [
        'Mark the games you want to import.',
        'If a game is missing, open Browse files and select its executable (.exe) or shortcut (.lnk).',
        'Choose Review selection and confirm to add the games to your library.',
      ], 'import'],
      ['Link your accounts', 'Settings  ›  Users and Accounts  ›  Linked Services', [
        'Choose Steam or Epic Games and sign in.',
        'Installed games appear in your library and on Home if your carousel is empty.',
      ], 'accounts'],
      ['Set up an emulator', 'Settings  ›  Emulation', [
        'Choose a console and locate the emulator executable.',
        'Add your ROM folder, scan it and finish setup to import your games.',
      ], 'emulator'],
      ['Edit game metadata', 'Home  ›  Game  ›  ⋯', [
        'Select a game in the carousel and open the three dots (⋯) next to the play button.',
        'In Edit Data, change the title, description, cover, background or logo.',
        'Choose Save to apply your changes.',
      ], 'metadata'],
      ['Choose data sources', 'Settings  ›  Accessibility  ›  Smart Sync', [
        'Select a field and press ✕ or Enter to cycle through sources. Try Steam for the description and SteamGridDB for the cover.',
        'Choose None to skip a field. Your choices apply when you sync game data.',
      ], 'sources'],
      ['Use the in-game overlay', 'Settings  ›  Accessibility  ›  Game Overlay', [
        'Press ✕ or Enter on Enable Game Overlay to turn it on or off.',
        'If enabled, choose a shortcut under Button Combination. Press it during a game to open or close the overlay.',
      ], 'overlay'],
      ['More tips and guides', 'Control Center  ›  Featured suggestions', [
        'Press Share on your controller or Home on your keyboard and open Featured suggestions.',
        'Choose a guide to customize widgets, change your background or set up trailers.',
      ], 'tips'],
      ['Ready to play', 'Home  ›  Game Library', [
        'Find your library at the end of the carousel.',
        'Use filters to find games.',
        'To take this tour again, open Settings and select User’s Guide.',
      ], 'finish'],
    ],
  },
  pt: {
    title: 'Primeiros passos', next: 'Seguinte', finish: 'Concluir', skip: 'Saltar guia',
    pages: [
      ['Boas-vindas ao WPS5', 'Uma visita rápida', [
        'Usa os botões de direção ou o manípulo para navegar.',
        'Prime ✕ para escolher e ○ para voltar.',
        'No teclado, usa as setas, Enter e Esc.',
      ], 'welcome'],
      ['Escolhe o teu perfil', 'Seleção de utilizador  ›  Adicionar utilizador', [
        'Começa com Player 1 ou vai para a esquerda e escolhe + para criar outro perfil.',
        'Para mudar o nome, seleciona o perfil e prime Options.',
      ], 'profile'],
      ['Personaliza o perfil', 'Definições  ›  Utilizadores e Contas  ›  Conta', [
        'Em Editar perfil podes mudar o nome, a foto e a capa.',
        'Escolhe um avatar ou procura uma imagem no computador com o comando.',
      ], 'avatar'],
      ['Como adicionar jogos', 'Início ou Centro de controlo', [
        'Abre o widget «Adicionar Jogo» no Início.',
        'Também podes premir Share no comando ou Home no teclado e escolher o cartão «Adicionar jogo» no Centro de controlo.',
      ], 'add'],
      ['Escolhe os jogos', 'Adicionar jogo  ›  Programas instalados', [
        'Marca os jogos que queres importar.',
        'Se faltar algum, abre «Explorar arquivos» e escolhe o executável (.exe) ou o atalho (.lnk).',
        'Abre «Revisar seleção» e confirma para adicionar os jogos à biblioteca.',
      ], 'import'],
      ['Liga as tuas contas', 'Definições  ›  Utilizadores e Contas  ›  Serviços vinculados', [
        'Escolhe Steam ou Epic Games e inicia sessão.',
        'Os jogos instalados aparecem na biblioteca e também no Início se o carrossel estiver vazio.',
      ], 'accounts'],
      ['Configura um emulador', 'Definições  ›  Emulação', [
        'Escolhe uma consola e localiza o executável do emulador.',
        'Adiciona a pasta das tuas ROMs, analisa-a e conclui a configuração para importar os jogos.',
      ], 'emulator'],
      ['Edita os metadados', 'Início  ›  Jogo  ›  ⋯', [
        'Escolhe um jogo no carrossel e abre os três pontos (⋯) junto ao botão de jogar.',
        'No editor, muda o título, a descrição, a capa, o fundo ou o logótipo.',
        'Escolhe «Salvar» para aplicar as alterações.',
      ], 'metadata'],
      ['Escolhe as fontes de dados', 'Definições  ›  Acessibilidade  ›  Sincronização Inteligente', [
        'Escolhe um campo e prime ✕ ou Enter para mudar a fonte. Podes usar o Steam para a descrição e o SteamGridDB para a capa.',
        'Escolhe «Nenhum» para ignorar um campo. As tuas escolhas aplicam-se ao sincronizar os dados do jogo.',
      ], 'sources'],
      ['Usa o overlay no jogo', 'Definições  ›  Acessibilidade  ›  Menu Sobreposto (Overlay)', [
        'Prime ✕ ou Enter em «Ativar Menu Sobreposto» para o ligar ou desligar.',
        'Se o ativares, escolhe um atalho em «Combinação de Botões». Durante o jogo, usa esse atalho para abrir ou fechar o menu.',
      ], 'overlay'],
      ['Mais guias e sugestões', 'Centro de controlo  ›  Sugestões em destaque', [
        'Prime Share no comando ou Home no teclado e abre «Sugestões em destaque».',
        'Escolhe um guia para personalizar os widgets, mudar o fundo ou configurar os trailers.',
      ], 'tips'],
      ['Tudo pronto para jogar', 'Início  ›  Biblioteca', [
        'Encontra a biblioteca no fim do carrossel.',
        'Usa os filtros para procurar jogos.',
        'Para repetir esta visita, abre as Definições e escolhe Guia do Utilizador.',
      ], 'finish'],
    ],
  },
};
