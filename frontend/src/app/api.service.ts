import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../environments/environment';

export interface Source { n: number; docId: string; title: string; score: number; snippet: string; }
export interface ChatReply { answer: string; sources: Source[]; }
export interface DocItem { docId: string; title: string; createdAt: string; chunks: number; }
export interface Turn { role: 'user' | 'assistant'; text: string; }

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private base = environment.apiUrl.replace(/\/$/, '');
  private headers = new HttpHeaders({ 'x-api-key': environment.apiKey });

  chat(question: string, history: Turn[]) {
    return this.http.post<ChatReply>(`${this.base}/chat`, { question, history }, { headers: this.headers });
  }
  docs() {
    return this.http.get<{ docs: DocItem[] }>(`${this.base}/docs`, { headers: this.headers });
  }
  addDoc(title: string, text: string) {
    return this.http.post<{ docId: string; chunks: number }>(`${this.base}/docs`, { title, text }, { headers: this.headers });
  }
  removeDoc(id: string) {
    return this.http.delete(`${this.base}/docs/${id}`, { headers: this.headers });
  }
}
