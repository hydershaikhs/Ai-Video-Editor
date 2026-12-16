import { PhaseRoadmapNotice } from '@/components/PhaseRoadmapNotice';

export default function ComputerControlPage() {
  return (
    <PhaseRoadmapNotice
      title="Autonomous Computer Control"
      phase="Phase 2"
      summary="Permission-tiered Windows UI Automation, Chrome/Playwright automation, and workspace-restricted execution."
      plannedCapabilities={[
        '6-tier permission gating with explicit confirmation tokens for destructive actions',
        'Windows UI Automation & safe launchers for Premiere Pro, Blender, and Chrome',
        'Playwright supervised workflows with human handoff for auth/CAPTCHA/payments',
      ]}
    />
  );
}
