import { browser } from 'wxt/browser';

const version = document.getElementById('version');
if (version) version.textContent = `Version: ${browser.runtime.getManifest().version}`;
