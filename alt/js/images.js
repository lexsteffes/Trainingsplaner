/* Bilder einlesen, verkleinern und unter einer Inhalts-ID speichern. */
'use strict';

const Images = (() => {
  const MAX = 1400; // längste Seite in Pixel – reicht für scharfen A4-Druck

  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Bild konnte nicht gelesen werden'));
      };
      img.src = url;
    });
  }

  async function sha(text) {
    if (crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback (z.B. ohne HTTPS): einfacher Hash
    let h1 = 0x811c9dc5, h2 = 0;
    for (let i = 0; i < text.length; i++) {
      h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619);
      h2 = (h2 * 31 + text.charCodeAt(i)) | 0;
    }
    return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16) + text.length.toString(16);
  }

  /** Nimmt eine Bild-Datei, gibt die gespeicherte Bild-ID zurück. */
  async function fromBlob(blob) {
    const { img, url } = await loadImage(blob);
    try {
      let w = img.naturalWidth, hgt = img.naturalHeight;
      const scale = Math.min(1, MAX / Math.max(w, hgt));
      w = Math.round(w * scale);
      hgt = Math.round(hgt * scale);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hgt;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, hgt);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, hgt);
      // Zeichnungen sind als PNG oft kleiner & schärfer, Fotos als JPEG.
      const jpg = c.toDataURL('image/jpeg', 0.86);
      const png = c.toDataURL('image/png');
      const dataUrl = png.length < jpg.length * 1.15 ? png : jpg;
      const ext = dataUrl.startsWith('data:image/png') ? 'png' : 'jpg';
      const id = (await sha(dataUrl)) + '.' + ext;
      await Store.putImage(id, dataUrl);
      return id;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Liest ein Bild aus einem Einfüge-Ereignis (Strg+V). */
  function blobFromPaste(e) {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return null;
    for (const it of items) if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
    return null;
  }

  /** Liest ein Bild aus der Zwischenablage über die Clipboard-API (Button "Einfügen"). */
  async function blobFromClipboard() {
    if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('Dieser Browser erlaubt kein Einfügen per Knopf. Bitte Strg+V / Cmd+V benutzen.');
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const type = it.types.find((t) => t.startsWith('image/'));
      if (type) return await it.getType(type);
    }
    throw new Error('In der Zwischenablage ist kein Bild.');
  }

  return { fromBlob, blobFromPaste, blobFromClipboard };
})();
