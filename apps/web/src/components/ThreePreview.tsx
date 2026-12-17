'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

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
    const height = 300;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090b10');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 0.8, 5.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 5, 4);
    scene.add(keyLight);

    const color = new THREE.Color(accentHex || '#38bdf8');
    const mat = new THREE.MeshStandardMaterial({
      color,
      metalness: 0.6,
      roughness: 0.25,
    });

    const primaryGeo =
      styleMode === '3d_infographic_stage'
        ? new THREE.TorusKnotGeometry(0.95, 0.26, 96, 16)
        : new THREE.BoxGeometry(2.6, 0.85, 0.45);
    const primaryMesh = new THREE.Mesh(primaryGeo, mat);
    scene.add(primaryMesh);

    const ringGeo = new THREE.TorusGeometry(1.85, 0.04, 16, 64);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x818cf8, metalness: 0.7, roughness: 0.3 });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2.6;
    scene.add(ringMesh);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      primaryMesh.rotation.y += 0.012;
      primaryMesh.rotation.x = Math.sin(Date.now() * 0.001) * 0.16;
      ringMesh.rotation.z -= 0.008;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      primaryGeo.dispose();
      ringGeo.dispose();
      mat.dispose();
      ringMat.dispose();
      renderer.dispose();
    };
  }, [accentHex, headline, styleMode]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#090b10]">
      <div ref={mountRef} className="h-[300px] w-full" />
      <div className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs font-semibold tracking-wider text-slate-200 drop-shadow">
        {headline || 'HYDER 3D PREVIEW'} · Interactive Three.js Viewport
      </div>
    </div>
  );
}
