import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function MotionGraphicsPage() {
  return (
    <PhaseRoadmapNotice
      title="3D Motion Graphics Engine"
      phase="Phase 6"
      summary="Scene-brief-driven Remotion, Blender headless Python (bpy), and Three.js motion graphics generation."
      plannedCapabilities={[
        'Actual 3D Blender scenes (3D typography, camera paths, lighting) rendered via EEVEE',
        'Programmatic Remotion kinetic typography, animated infographics, and charts',
        'Interactive Three.js preview viewport integrated with FFmpeg compositing',
      ]}
    />
  );
}
