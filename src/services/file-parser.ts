import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MaterialChunk, MaterialSource } from '@/types/project';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function extractRealMetrics(text: string): string[] {
  const matches = text.match(/\d+(?:\.\d+)?\s*(?:%|万|亿|千|元|倍|x|天|小时|人|家|亩)/gi) ?? [];
  return Array.from(new Set(matches.map((m) => m.trim()))).slice(0, 4);
}

export function splitTextIntoMaterialChunks(
  sourceId: string,
  fullText: string,
  sectionPrefix = '片段'
): MaterialChunk[] {
  const normalized = fullText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const grouped: string[] = [];
  let buffer = '';
  for (const p of paragraphs) {
    if (buffer && buffer.length + p.length > 750) {
      grouped.push(buffer);
      buffer = p;
    } else {
      buffer = buffer ? `${buffer}\n${p}` : p;
    }
    if (grouped.length >= 12) break;
  }
  if (buffer && grouped.length < 12) {
    grouped.push(buffer);
  }

  return grouped.map((content, idx) => {
    const firstLine = content.split('\n')[0].replace(/^#+\s*/, '').trim();
    const title =
      firstLine.length > 4 && firstLine.length <= 40
        ? firstLine
        : `${sectionPrefix} #${idx + 1}`;
    return {
      id: `${sourceId}_c${idx + 1}`,
      sourceId,
      title,
      pageOrSection: `${sectionPrefix} ${idx + 1}`,
      content: content.slice(0, 900),
      keyMetrics: extractRealMetrics(content),
      selected: true,
    };
  });
}

async function extractDocxText(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const docXml = await zip.file('word/document.xml')?.async('text');
  if (!docXml) {
    throw new Error('无法读取 Word 文档正文 (word/document.xml)');
  }
  const parser = new DOMParser();
  const xml = parser.parseFromString(docXml, 'application/xml');
  const paragraphs = Array.from(xml.getElementsByTagName('w:p'));
  const lines: string[] = [];
  for (const p of paragraphs) {
    const runs = Array.from(p.getElementsByTagName('w:t'));
    const text = runs.map((r) => r.textContent ?? '').join('').trim();
    if (text) lines.push(text);
  }
  return lines.join('\n\n');
}

async function extractPptxText(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
      return na - nb;
    });

  const parser = new DOMParser();
  const slidesText: string[] = [];
  for (const name of slideNames) {
    const slideXml = await zip.file(name)?.async('text');
    if (!slideXml) continue;
    const xml = parser.parseFromString(slideXml, 'application/xml');
    const nodes = Array.from(xml.getElementsByTagName('a:t'));
    const text = nodes.map((n) => n.textContent ?? '').join(' ').trim();
    if (text) {
      slidesText.push(`[${name.replace(/^ppt\/slides\/|\.xml$/gi, '')}] ${text}`);
    }
  }
  return slidesText.join('\n\n');
}

async function extractPdfText(file: File): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageTexts: string[] = [];
  const maxPages = Math.min(pdf.numPages, 40);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    const text = strings.join(' ').trim();
    if (text) {
      pageTexts.push(`[P.${p}] ${text}`);
    }
  }
  return pageTexts.join('\n\n');
}

export async function parseUploadedMaterial(file: File): Promise<MaterialSource> {
  const id = `mat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'txt';
  const fileType: MaterialSource['fileType'] =
    ext === 'pdf' || ext === 'docx' || ext === 'md' || ext === 'txt' || ext === 'pptx'
      ? ext
      : 'txt';

  try {
    let rawText = '';
    if (ext === 'docx') {
      rawText = await extractDocxText(file);
    } else if (ext === 'pptx') {
      rawText = await extractPptxText(file);
    } else if (ext === 'pdf') {
      rawText = await extractPdfText(file);
    } else {
      rawText = await file.text();
    }

    const chunks = splitTextIntoMaterialChunks(
      id,
      rawText,
      ext === 'pdf' ? 'PDF 摘录' : ext === 'docx' ? 'Word 段落' : '文档片段'
    );

    if (chunks.length === 0) {
      return {
        id,
        name: file.name,
        fileType,
        fileSize: file.size,
        status: 'error',
        errorMessage: '未从文件中提取到可读文本（若为纯图片扫描件，请直接复制文本粘贴导入）',
        chunks: [],
        createdAt: new Date().toISOString(),
      };
    }

    return {
      id,
      name: file.name,
      fileType,
      fileSize: file.size,
      status: 'ready',
      chunks,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      id,
      name: file.name,
      fileType,
      fileSize: file.size,
      status: 'error',
      errorMessage: (err as Error).message || '文件解析失败',
      chunks: [],
      createdAt: new Date().toISOString(),
    };
  }
}
