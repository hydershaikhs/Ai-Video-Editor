import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function VideoStudioPage() {
  return (
    <PhaseRoadmapNotice
      title="Video Studio"
      phase="Phase 6"
      summary="Full FFmpeg + QSV local editing pipeline for 1-hour+ footage with J/L cuts, silence removal, reframing, audio ducking, and color correction."
      plannedCapabilities={[
        'Resumable chunked rendering & EDL timeline compilation on D: drive',
        'Active-speaker reframing, B-roll overlays, and subtitle synchronization',
        'Post-render Quality Control verification & selective segment re-render',
      ]}
    />
  );
}
