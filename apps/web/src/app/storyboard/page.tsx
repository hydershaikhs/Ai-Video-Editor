import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function StoryboardPage() {
  return (
    <PhaseRoadmapNotice
      title="Storyboard & Creative Direction"
      phase="Phase 4"
      summary="Mandatory pre-render storyboard stage driven by Director, Storytelling, and Storyboard services with full scene approval gates."
      plannedCapabilities={[
        '16-field structured storyboard scene cards tied to verified transcript timestamps',
        'Inline scene editing, B-roll replacement, and Google Flow/Veo clip assignment',
        'Strict render gate requiring user approval unless Automatic Mode is enabled',
      ]}
    />
  );
}
