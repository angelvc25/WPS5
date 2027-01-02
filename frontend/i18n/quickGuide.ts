import type { Language } from './translations';

type Guide = {
  title: string;
  next: string;
  finish: string;
  skip: string;
  pages: [string, string, string][];
};

export const quickGuide: Record<Language, Guide> = {
  es: {
    title: 'Primeros pasos', next: 'Siguiente', finish: 'Terminar', skip: 'Saltar guía',
    pages: [
      ['Te damos la bienvenida a WPS5', 'Tu primer recorrido', 'Usa la cruceta o el joystick para moverte. Pulsa ✕ para elegir y ○ para volver. Con el teclado, usa las flechas, Intro y Esc.'],
      ['Elige tu perfil', 'Selección de usuario  ›  Agregar usuario', 'Puedes empezar con Player 1 o ir a la izquierda y pulsar + para crear otro perfil. Para cambiarle el nombre, selecciónalo y abre Options.'],
      ['Dale tu estilo', 'Ajustes  ›  Usuarios y cuentas  ›  Cuenta', 'En Editar perfil puedes cambiar tu nombre, foto y portada. Elige un avatar o busca una imagen en tu equipo con el mando.'],
      ['Añade tu primer juego', 'Inicio  ›  Agregar juego', 'Marca los programas que quieras añadir y revisa la selección antes de confirmar. Si falta alguno, abre Explorar archivos y elige su archivo .exe.'],
      ['Conecta tus cuentas', 'Ajustes  ›  Usuarios y cuentas  ›  Servicios vinculados', 'Elige Steam o Epic Games e inicia sesión. Los juegos instalados aparecerán en la biblioteca y, si el carrusel está vacío, también en Inicio.'],
      ['Configura un emulador', 'Ajustes  ›  Emulación', 'Elige una consola y localiza el ejecutable del emulador. Añade la carpeta de tus ROM, escanéala y finaliza la configuración para importar los juegos.'],
      ['Todo listo para jugar', 'Inicio  ›  Biblioteca', 'Al final del carrusel encontrarás la biblioteca. Usa sus filtros para buscar juegos. Para repetir este recorrido, abre Ajustes y entra en Guía del usuario.'],
    ],
  },
  en: {
    title: 'Getting started', next: 'Next', finish: 'Finish', skip: 'Skip guide',
    pages: [
      ['Welcome to WPS5', 'A quick tour', 'Move with the D-pad or stick. Press ✕ to select and ○ to go back. On a keyboard, use the arrow keys, Enter and Esc.'],
      ['Choose your profile', 'User selection  ›  Add User', 'Start with Player 1 or move left and select + to create another profile. To rename it, highlight the profile and press Options.'],
      ['Make it yours', 'Settings  ›  Users and Accounts  ›  Account', 'Open Edit Profile to change your name, picture and cover. Choose an avatar or browse your computer for an image with your controller.'],
      ['Add your first game', 'Home  ›  Add Game', 'Mark the programs you want and review your selection before confirming. If a game is missing, choose Browse files and select its .exe file.'],
      ['Link your accounts', 'Settings  ›  Users and Accounts  ›  Linked Services', 'Choose Steam or Epic Games and sign in. Installed games appear in your library and on Home if your carousel is empty.'],
      ['Set up an emulator', 'Settings  ›  Emulation', 'Choose a console and locate the emulator executable. Add your ROM folder, scan it and finish setup to import your games.'],
      ['Ready to play', 'Home  ›  Game Library', 'Find your library at the end of the carousel. Use filters to find games. To take this tour again, open Settings and select User’s Guide.'],
    ],
  },
  pt: {
    title: 'Primeiros passos', next: 'Seguinte', finish: 'Concluir', skip: 'Saltar guia',
    pages: [
      ['Boas-vindas ao WPS5', 'Uma visita rápida', 'Usa os botões de direção ou o manípulo para navegar. Prime ✕ para escolher e ○ para voltar. No teclado, usa as setas, Enter e Esc.'],
      ['Escolhe o teu perfil', 'Seleção de utilizador  ›  Adicionar utilizador', 'Começa com Player 1 ou vai para a esquerda e escolhe + para criar outro perfil. Para mudar o nome, seleciona o perfil e prime Options.'],
      ['Personaliza o perfil', 'Definições  ›  Utilizadores e Contas  ›  Conta', 'Em Editar perfil podes mudar o nome, a foto e a capa. Escolhe um avatar ou procura uma imagem no computador com o comando.'],
      ['Adiciona um jogo', 'Início  ›  Adicionar jogo', 'Marca os programas que queres e revê a seleção antes de confirmar. Se faltar um jogo, abre Explorar ficheiros e escolhe o ficheiro .exe.'],
      ['Liga as tuas contas', 'Definições  ›  Utilizadores e Contas  ›  Serviços vinculados', 'Escolhe Steam ou Epic Games e inicia sessão. Os jogos instalados aparecem na biblioteca e também no Início se o carrossel estiver vazio.'],
      ['Configura um emulador', 'Definições  ›  Emulação', 'Escolhe uma consola e localiza o executável do emulador. Adiciona a pasta das tuas ROMs, analisa-a e conclui a configuração para importar os jogos.'],
      ['Tudo pronto para jogar', 'Início  ›  Biblioteca', 'Encontra a biblioteca no fim do carrossel. Usa os filtros para procurar jogos. Para repetir esta visita, abre as Definições e escolhe Guia do Utilizador.'],
    ],
  },
};
