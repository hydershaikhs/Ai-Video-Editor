'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

function makeTitleTexture(headline: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = accentHex || '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 58px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((headline || 'HYDER VIEW3 3D').slice(0, 28), canvas.width / 2, canvas.height / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function ThreePreview({
  headline,
  accentHex,
  styleMode,
}: {
  headline: string;
  accentHex: string;
  styleMode: string;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = 320;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090b10');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0.65, 5.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.position.set(4, 5, 5);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(new THREE.Color(accentHex || '#38bdf8'), 3.0, 20);
    rimLight.position.set(-3, -2, 3);
    scene.add(rimLight);

    const titleTex = makeTitleTexture(headline, accentHex);
    const cardGeo = new THREE.BoxGeometry(3.4, 0.9, 0.18);
    const sideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex || '#38bdf8'),
      metalness: 0.7,
      roughness: 0.25,
    });
    const faceMat = new THREE.MeshStandardMaterial({ map: titleTex, roughness: 0.35, metalness: 0.15 });
    const cardMesh = new THREE.Mesh(cardGeo, [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat]);
    scene.add(cardMesh);

    const ringGeo =
      styleMode === '3d_infographic_stage'
        ? new THREE.TorusKnotGeometry(1.75, 0.06, 96, 16)
        : new THREE.TorusGeometry(2.05, 0.045, 16, 72);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x818cf8,
      metalness: 0.75,
      roughness: 0.25,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2.4;
    ringMesh.position.z = -0.35;
    scene.add(ringMesh);

    // 3D particle depth starfield
    const count = 140;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 9;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 5 - 1;
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const ptsMat = new THREE.PointsMaterial({
      color: new THREE.Color(accentHex || '#38bdf8'),
      size: 0.06,
      transparent: true,
      opacity: 0.85,
    });
    const stars = new THREE.Points(ptsGeo, ptsMat);
    scene.add(stars);

    // Interactive mouse drag orbit
    let dragging = false;
    let targetRotY = 0;
    let targetRotX = 0;
    const onPointerDown = () => {
      dragging = true;
    };
    const onPointerUp = () => {
      dragging = false;
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (!dragging) return;
      targetRotY = Math.max(-0.85, Math.min(0.85, targetRotY + ev.movementX * 0.008));
      targetRotX = Math.max(-0.45, Math.min(0.45, targetRotX + ev.movementY * 0.008));
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointermove', onPointerMove);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = Date.now() * 0.0012;
      cardMesh.rotation.y = targetRotY + Math.sin(t) * 0.22;
      cardMesh.rotation.x = targetRotX + Math.cos(t * 0.8) * 0.09;
      ringMesh.rotation.z -= 0.01;
      stars.rotation.y += 0.002;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointermove', onPointerMove);
      cardGeo.dispose();
      ringGeo.dispose();
      ptsGeo.dispose();
      titleTex.dispose();
      sideMat.dispose();
      faceMat.dispose();
      ringMat.dispose();
      ptsMat.dispose();
      renderer.dispose();
    };
  }, [accentHex, headline, styleMode]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#090b10]">
      <div ref={mountRef} className="h-[320px] w-full cursor-grab active:cursor-grabbing" />
      <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[11px] font-medium tracking-wide text-slate-300 drop-shadow">
        View3 Interactive WebGL 3D Viewport · Drag to Orbit Camera
      </div>
    </div>
  );
}
