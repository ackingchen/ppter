export type WorkflowStage = 'input' | 'outline' | 'layout_edit' | 'visual_gen';

export type DesignMode = 'competition-kit' | 'minimal-classic';

export type MaterialStatus = 'uploading' | 'parsing' | 'ready' | 'error';

export interface MaterialChunk {
  id: string;
  sourceId: string;
  title?: string;
  content: string;
  pageOrSection?: string;
  keyMetrics?: string[];
  selected: boolean;
}

export interface MaterialSource {
  id: string;
  name: string;
  fileType: 'pdf' | 'docx' | 'md' | 'txt' | 'pptx' | 'pasted_text';
  fileSize?: number;
  status: MaterialStatus;
  errorMessage?: string;
  chunks: MaterialChunk[];
  createdAt: string;
}

export interface GenerationPreferences {
  prompt: string;
  targetPageCount: number | 'auto';
  audience: string;
  tone: 'professional' | 'concise' | 'storytelling' | 'persuasive';
  density: 'minimal' | 'balanced' | 'detailed';
  language: 'zh-CN' | 'en-US' | 'bilingual';
  designMode?: DesignMode;
}

export interface Project {
  id: string;
  title: string;
  stage: WorkflowStage;
  templateId: string;
  materials: MaterialSource[];
  preferences: GenerationPreferences;
  updatedAt: string;
  createdAt: string;
}
