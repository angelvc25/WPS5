'use strict';

const { registerSystemIpc } = require('./system');
const { registerMetadataIpc } = require('./metadata');
const { registerEmulationIpc } = require('./emulation');
const { registerSteamIpc } = require('./steam');
const { registerOverlayIpc } = require('./overlay');
const { registerLibraryIpc } = require('./library');
const { registerEpicIpc } = require('./epic');

function registerAllIpcHandlers(ctx) {
  registerSystemIpc(ctx);
  registerMetadataIpc(ctx);
  registerEmulationIpc(ctx);
  registerSteamIpc(ctx);
  registerOverlayIpc(ctx);
  registerLibraryIpc(ctx);
  registerEpicIpc(ctx);
}

module.exports = {
  registerAllIpcHandlers,
  registerSystemIpc,
  registerMetadataIpc,
  registerEmulationIpc,
  registerSteamIpc,
  registerOverlayIpc,
  registerLibraryIpc,
  registerEpicIpc,
};
