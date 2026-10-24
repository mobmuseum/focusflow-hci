import type { Condition } from "@/lib/condition";
import type { ReaderSettings } from "@/lib/settings";
export interface Participant {
  id: string;
  condition: Condition;
}
export interface Identity {
  userId: string;
  displayName: string;
  participant: Participant;
  researcher?: boolean;
}
export interface Sentence {
  id: string;
  text: string;
}
export interface Paragraph {
  id: string;
  text: string;
  sentences: Sentence[];
  page?: number;
}
export type DocumentFormat = "paste" | "txt" | "md" | "pdf";
export interface ReadingDocument {
  id: string;
  title: string;
  format: DocumentFormat;
  paragraphs: Paragraph[];
  characterCount: number;
  pageCount: number;
  createdAt: string;
}
export interface DocumentSummary {
  id: string;
  title: string;
  format: DocumentFormat;
  characterCount: number;
  pageCount: number;
  createdAt: string;
}
export interface UserState {
  identity: Identity;
  settings: ReaderSettings;
}
