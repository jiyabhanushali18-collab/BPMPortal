// src/utils/files.js — Getting a chosen file ready to upload

import { i18nT } from '../i18n';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED = ['application/pdf', 'image/jpeg', 'image/png'];
// Photos from a phone are large; shrink them to something that is still easy to read
const PHOTO_LIMIT_BYTES = 1.5 * 1024 * 1024;
const LONGEST_SIDE = 2200;

export function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(i18nT('We could not read this picture.'))); };
    img.src = url;
  });
}

async function shrinkPhoto(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // a transparent background would turn black as a JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) return file;
  const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

/** Check a chosen file and shrink big photos. Returns a File, or throws an Error with a plain message. */
export async function prepareFile(file) {
  if (!ALLOWED.includes(file.type)) throw new Error(i18nT('Please choose a PDF, JPG or PNG file.'));
  let ready = file;
  if (file.type !== 'application/pdf' && file.size > PHOTO_LIMIT_BYTES) {
    try { ready = await shrinkPhoto(file); } catch { ready = file; }
  }
  if (ready.size > MAX_UPLOAD_BYTES) {
    throw new Error(i18nT('This file is {{size}}. Please choose one under 5 MB.', { size: formatSize(ready.size) }));
  }
  return ready;
}
