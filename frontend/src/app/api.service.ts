import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../environments/environment';

export interface Source { n: number; docId: string; title: string; score: number; snippet: string; }
export interface ChatReply { answer: string; sources: Source[]; }
export type DocStatus = 'uploading' | 'processing' | 'ready' | 'failed';
export interface DocItem { docId: string; title: string; filename: string; status: DocStatus; chunks?: number; error?: string; createdAt: string; }
export interface Turn { role: 'user' | 'assistant'; text: string; }

const KEY = 'neon-rag-key';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private base = environment.apiUrl.replace(/\/$/, '');

  authed = signal(!!this.stored());

  private stored(): string {
    try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
  }
  private headers(k = this.stored()) { return { headers: new HttpHeaders({ 'x-api-key': k }) }; }
  // Un 401 cierra la sesión y vuelve a la pantalla de acceso
  private guard<T>(o: Observable<T>) {
    return o.pipe(tap({ error: (e) => { if (e?.status === 401) this.logout(); } }));
  }

  login(k: string) {
    return this.http.get<{ docs: DocItem[] }>(`${this.base}/docs`, this.headers(k)).pipe(
      tap(() => { try { localStorage.setItem(KEY, k); } catch { /* sin storage */ } this.authed.set(true); }),
    );
  }
  logout() {
    try { localStorage.removeItem(KEY); } catch { /* sin storage */ }
    this.authed.set(false);
  }

  chat(question: string, history: Turn[]) {
    return this.guard(this.http.post<ChatReply>(`${this.base}/chat`, { question, history }, this.headers()));
  }
  docs() {
    return this.guard(this.http.get<{ docs: DocItem[] }>(`${this.base}/docs`, this.headers()));
  }
  prepareUpload(title: string, filename: string) {
    return this.guard(this.http.post<{ docId: string; uploadUrl: string; contentType: string }>(
      `${this.base}/docs/upload`, { title, filename }, this.headers()));
  }
  // PUT directo a S3 con la URL prefirmada (sin x-api-key)
  putFile(url: string, file: File, contentType: string) {
    return this.http.put(url, file, { headers: new HttpHeaders({ 'Content-Type': contentType }), responseType: 'text' });
  }
  docUrl(id: string) {
    return this.guard(this.http.get<{ url: string }>(`${this.base}/docs/${id}/url`, this.headers()));
  }
  removeDoc(id: string) {
    return this.guard(this.http.delete(`${this.base}/docs/${id}`, this.headers()));
  }
}
