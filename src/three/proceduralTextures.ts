import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  checkerMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function configureTexture(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  // 1. Asphalt Albedo & Micro-Aggregate Bump
  const aspCanvas = document.createElement('canvas');
  aspCanvas.width = 512;
  aspCanvas.height = 512;
  const ctx = aspCanvas.getContext('2d')!;

  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tire rubber wear tracks
  const wearGrad = ctx.createLinearGradient(0, 0, 512, 0);
  wearGrad.addColorStop(0.0, 'rgba(15,17,22,0.0)');
  wearGrad.addColorStop(0.24, 'rgba(12,14,18,0.28)');
  wearGrad.addColorStop(0.36, 'rgba(12,14,18,0.08)');
  wearGrad.addColorStop(0.64, 'rgba(12,14,18,0.08)');
  wearGrad.addColorStop(0.76, 'rgba(12,14,18,0.28)');
  wearGrad.addColorStop(1.0, 'rgba(15,17,22,0.0)');
  ctx.fillStyle = wearGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Aggregate mineral speckles
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = Math.floor(28 + rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);

    const bv = Math.floor(95 + rand() * 70);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x * 0.5, y * 0.5, 2, 2);
  }

  // Crisp white outer track borders
  ctx.fillStyle = '#e8ecf2';
  ctx.fillRect(14, 0, 12, 512);
  ctx.fillRect(512 - 26, 0, 12, 512);

  // Subtle amber-white dashed center racing guide
  ctx.fillStyle = 'rgba(245, 200, 96, 0.72)';
  for (let y = 16; y < 512; y += 96) {
    ctx.fillRect(252, y, 8, 44);
  }

  const asphaltMap = configureTexture(new THREE.CanvasTexture(aspCanvas), maxAnisotropy, true, 1, 1);
  const asphaltBump = configureTexture(new THREE.CanvasTexture(bumpCanvas), maxAnisotropy, false, 2, 2);

  // 2. Red & White Racing Curb
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cCtx = curbCanvas.getContext('2d')!;
  cCtx.fillStyle = '#d62828';
  cCtx.fillRect(0, 0, 128, 128);
  cCtx.fillStyle = '#f1f5f9';
  cCtx.fillRect(0, 128, 128, 128);
  // Slight weathering line
  cCtx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  cCtx.fillRect(0, 0, 12, 256);
  const curbMap = configureTexture(new THREE.CanvasTexture(curbCanvas), maxAnisotropy, true, 1, 1);

  // 3. Checkered Start/Finish Strip
  const chkCanvas = document.createElement('canvas');
  chkCanvas.width = 256;
  chkCanvas.height = 128;
  const chkCtx = chkCanvas.getContext('2d')!;
  const cell = 32;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      chkCtx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#111827';
      chkCtx.fillRect(c * cell, r * cell, cell, cell);
    }
  }
  const checkerMap = configureTexture(new THREE.CanvasTexture(chkCanvas), maxAnisotropy, true, 2, 1);

  // 4. Woven Carbon Fiber Albedo & Bump
  const carbCanvas = document.createElement('canvas');
  carbCanvas.width = 128;
  carbCanvas.height = 128;
  const cbCtx = carbCanvas.getContext('2d')!;
  cbCtx.fillStyle = '#15181e';
  cbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const shift = ((y / 8) % 2) * 4;
      cbCtx.fillStyle = '#262b35';
      cbCtx.fillRect((x + shift) % 128, y, 4, 4);
      cbCtx.fillStyle = '#1c2028';
      cbCtx.fillRect((x + shift + 4) % 128, y + 4, 4, 4);
    }
  }
  const carbonMap = configureTexture(new THREE.CanvasTexture(carbCanvas), maxAnisotropy, true, 6, 6);
  const carbonBump = configureTexture(new THREE.CanvasTexture(carbCanvas), maxAnisotropy, false, 6, 6);

  // 5. Soft Radial Contact Shadow Disc
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 256;
  shCanvas.height = 256;
  const sCtx = shCanvas.getContext('2d')!;
  const radGrad = sCtx.createRadialGradient(128, 128, 22, 128, 128, 122);
  radGrad.addColorStop(0.0, 'rgba(6, 10, 16, 0.72)');
  radGrad.addColorStop(0.55, 'rgba(6, 10, 16, 0.42)');
  radGrad.addColorStop(1.0, 'rgba(6, 10, 16, 0.0)');
  sCtx.fillStyle = radGrad;
  sCtx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  return {
    asphaltMap,
    asphaltBump,
    curbMap,
    checkerMap,
    carbonMap,
    carbonBump,
    contactShadowMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      curbMap.dispose();
      checkerMap.dispose();
      carbonMap.dispose();
      carbonBump.dispose();
      contactShadowMap.dispose();
    },
  };
}
