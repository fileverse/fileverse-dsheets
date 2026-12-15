import { chromium } from '@playwright/test';
import path from 'node:path';

export const GSHEETS_DIR = path.resolve(__dirname, '..', '.gsheets');
export const PROFILE_DIR = path.join(GSHEETS_DIR, 'profile-cft');
export const TOKEN_FILE = path.join(GSHEETS_DIR, 'token.json');
export const DEBUG_PORT = 9223;
export const CDP_URL = `http://127.0.0.1:${DEBUG_PORT}`;

// Chrome for Testing, the build Playwright bundles (no download needed).
export const chromeApp = () => chromium.executablePath();
