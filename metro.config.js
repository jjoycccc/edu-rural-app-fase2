const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Permite empaquetar config/offline-policy.xml como asset.
config.resolver.assetExts.push('xml');

module.exports = config;
