import type { Scene } from './scene.js';
export type ChapterId = 'contexto' | 'problema' | 'tecnica' | 'solucao' | 'tradeoff' | 'insight' | 'recap';
export type CalloutKind = 'insight' | 'dica' | 'alerta' | 'proxima';
export type Level = 'iniciante' | 'intermediario' | 'avancado';
export interface LessonMetric {
    key: string;
    label: string;
    unit?: string;
    better?: 'low' | 'high';
}
export interface LessonStep {
    short: string;
    chapter: ChapterId;
    title: string;
    body: string[];
    callout?: {
        kind: CalloutKind;
        text: string;
    };
    changes?: string[];
    metrics?: Record<string, number | null>;
    check?: {
        q: string;
        options: string[];
        answer: number;
        why: string;
    };
    scene: Scene;
}
export interface Lesson {
    id?: string;
    title: string;
    summary?: string;
    minutes: number;
    level: Level;
    area?: string;
    topic?: string;
    order?: number;
    metrics?: LessonMetric[];
    goals?: {
        text: string;
        step: number;
    }[];
    steps: LessonStep[];
}
export interface LessonOptions {
    backHref?: string;
    backLabel?: string;
    area?: {
        icon?: string;
        color?: string;
    } | null;
    nextHref?: string;
    nextLabel?: string; /** o passo em que abre */
    start?: number;
    onStep?: (step: number, furthest: number) => void;
}
export declare const CHAPTERS: Record<ChapterId, {
    label: string;
    tone: string;
}>;
export declare const CALLOUTS: Record<CalloutKind, {
    label: string;
    icon: string;
}>;
export declare const LEVELS: Record<Level, string>;
export declare function cleanHtml(source: string): string;
/** Monta a aula em `view` (um .view ou qualquer contêiner). Devolve a função que desmonta. */
export declare function mountLesson(view: HTMLElement, lesson: Lesson, { backHref, backLabel, area, nextHref, nextLabel, start, onStep }?: LessonOptions): () => void;
