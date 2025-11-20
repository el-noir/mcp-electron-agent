const { app, BrowserWindow, dialog, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const spawnAgent = require('./server');
const Store = require('electron-store');

const store = new Store();

let tray = null;
// Disable hardware acceleration to avoid libva / VA-API driver errors on some Linux setups
// This must run before app.whenReady()
// Disable hardware acceleration to avoid libva / VA-API driver errors on some Linux setups
// This must run before app.whenReady()
app.disableHardwareAcceleration();
// As an extra fallback, disable GPU entirely (optional: comment out if you need GPU features)
app.commandLine.appendSwitch('disable-gpu');

// Log and surface unhandled promise rejections so they don't silently warn and crash later.
process.on('unhandledRejection', (reason, promise) => {
	console.error('UnhandledPromiseRejection:', reason);
});


function createWindow() {
	const win = new BrowserWindow({
		width: 400,
		height: 300,
		show: false,
		webPreferences: {
			// Security hardening: disable nodeIntegration, enable contextIsolation, provide a preload bridge.
			nodeIntegration: false,
			contextIsolation: true,
			preload: path.join(__dirname, 'preload.js')
		}
	});
	win.loadFile('ui.html');
	return win;
}


app.whenReady().then(() => {
// Start the MCP HTTP agent (express) in-process
spawnAgent({
onConsentRequested: async ({ clientName, requestedPath }) => {
// check stored policies
const key = `${clientName}::${requestedPath}`;
const stored = store.get(key);
if (stored === 'allow') return true;
if (stored === 'deny') return false;


const result = dialog.showMessageBoxSync({
type: 'question',
buttons: ['Allow once', 'Allow always', 'Deny'],
defaultId: 0,
cancelId: 2,
title: 'MCP Consent',
message: `${clientName} wants to read files under:\n${requestedPath}`
});


if (result === 0) return true; // once
if (result === 1) { store.set(key, 'allow'); return true; }
store.set(key, 'deny');
return false;
}
});


const mainWindow = createWindow();


// Create tray icon only if the file exists, otherwise skip tray creation to avoid
// 'Failed to load image from path' runtime errors on systems without the icon.
try {
	const iconPath = path.join(__dirname, 'icon.png');
	if (fs.existsSync(iconPath)) {
		// prefer loading as nativeImage to get clearer errors if it fails
		const img = nativeImage.createFromPath(iconPath);
		if (!img.isEmpty()) {
			tray = new Tray(img);
		} else {
			console.warn('Icon found but failed to load, skipping tray icon:', iconPath);
		}
	} else {
		console.warn('Tray icon not found, skipping tray creation:', iconPath);
	}
} catch (err) {
	console.error('Error creating tray icon:', err);
}
const contextMenu = Menu.buildFromTemplate([
	{ label: 'Open UI', click: () => { if (mainWindow) mainWindow.show(); } },
	{ label: 'Quit', click: () => app.quit() }
]);
if (tray) {
	tray.setToolTip('MCP Local Agent');
	tray.setContextMenu(contextMenu);
} else {
	console.warn('Tray not initialized; showing main window directly.');
	mainWindow.show();
}
});


app.on('window-all-closed', () => {
// keep running in background
});