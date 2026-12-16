import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function VoiceStudioPage() {
  return (
    <PhaseRoadmapNotice
      title="Professional Voice Studio"
      phase="Phase 5"
      summary="Dedicated local audio restoration and mastering pipeline preserving the speaker's natural voice identity."
      plannedCapabilities={[
        'Noise reduction, de-essing, EQ, compression, and LUFS loudness normalization',
        'Silence & filler-word detection with safe breath/mouth-noise reduction',
        'Original vs Enhanced A/B comparison player and WAV/AAC/MP3 export',
      ]}
    />
  );
}
