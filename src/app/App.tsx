import React from 'react';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { ArtifactHeader } from '@/components/layout/ArtifactHeader';
import { ExportModal } from '@/components/layout/ExportModal';
import { SettingsModal } from '@/components/layout/SettingsModal';
import { GordenSkillModal } from '@/features/gorden-skill/GordenSkillModal';
import { AgentChatPanel } from '@/features/agent/AgentChatPanel';
import { EditorWorkspace } from '@/features/editor/EditorWorkspace';
import { InputStageView } from '@/features/input/InputStageView';
import { OutlineStageView } from '@/features/outline/OutlineStageView';
import { PresenterModal } from '@/features/presenter/PresenterModal';
import { useAgentChatStore } from '@/stores/agent-chat.store';
import { useProjectStore } from '@/stores/project.store';

export default function App() {
  const stage = useProjectStore((s) => s.stage);
  const chatOpen = useAgentChatStore((s) => s.chatOpen);

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-background text-foreground">
      <AppSidebar />

      {stage === 'input' ? (
        <InputStageView />
      ) : (
        <div className="flex-1 flex min-w-0 min-h-0">
          {chatOpen && <AgentChatPanel />}

          <section className="flex-1 flex flex-col min-w-0 min-h-0">
            <ArtifactHeader />
            {stage === 'outline' && <OutlineStageView />}
            {(stage === 'layout_edit' || stage === 'visual_gen') && <EditorWorkspace />}
          </section>
        </div>
      )}

      <PresenterModal />
      <ExportModal />
      <SettingsModal />
      <GordenSkillModal />
    </div>
  );
}
