import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function MediaLibraryPage() {
  return (
    <PhaseRoadmapNotice
      title="Personal Media Library & Memory"
      phase="Phase 3"
      summary="Indexed local library on D: drive with metadata extraction, semantic search via local embeddings, and preference memory."
      plannedCapabilities={[
        'Automated metadata indexing for B-roll, SFX, music, fonts, logos, and AI clips',
        'Local embedding semantic search (Ollama nomic-embed-text) + scene suitability tags',
        'Persistent user editing preference memory across projects',
      ]}
    />
  );
}
