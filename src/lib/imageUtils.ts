/**
 * Compresses an image File into a crisp, small JPEG data URL (max 60KB)
 * so profile avatars and salon logos work instantly & persist in Firestore
 * even before external object storage (Backlabz B2) is configured.
 */
export function compressImageFile(
  file: File,
  maxSize = 320,
  quality = 0.72,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Format non supporté. Utilisez JPG, PNG ou WebP.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image invalide.'));
      img.onload = () => {
        const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Traitement image indisponible.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 82000) {
          // Second pass at lower quality to stay safely under rule bound
          const smaller = canvas.toDataURL('image/jpeg', 0.5);
          if (smaller.length > 82000) {
            reject(new Error('Image trop lourde. Essayez une image plus légère ou une URL HTTPS.'));
            return;
          }
          resolve(smaller);
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
