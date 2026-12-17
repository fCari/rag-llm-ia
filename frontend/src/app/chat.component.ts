import { Component, ElementRef, ViewChild, inject, output, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, Source, Turn } from './api.service';

interface Msg { role: 'user' | 'assistant'; text: string; sources?: Source[]; error?: boolean; }

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="scroll" #scroller>
      @if (!msgs().length) {
        <div class="empty">
          <h2>Pregunta lo que necesites</h2>
          <p>Busco en tus documentos y cito la fuente de cada respuesta.</p>
          <button class="ghost" (click)="openLibrary.emit()">Agregar documentos</button>
        </div>
      }

      @for (m of msgs(); track $index) {
        <article class="msg" [class.user]="m.role === 'user'" [class.err]="m.error">
          <div class="bubble">{{ m.text }}</div>
          @if (m.sources?.length) {
            <div class="chips">
              @for (s of m.sources; track s.n) {
                <button class="chip" (click)="open.set(open() === s.n + m.text ? '' : s.n + m.text)">
                  <b>[{{ s.n }}]</b> {{ s.title }}
                </button>
              }
            </div>
            @for (s of m.sources; track s.n) {
              @if (open() === s.n + m.text) {
                <blockquote class="snip">{{ s.snippet }}… <small>Relevancia {{ s.score }}</small></blockquote>
              }
            }
          }
        </article>
      }

      @if (loading()) {
        <div class="msg"><div class="bubble think"><i></i><i></i><i></i></div></div>
      }
    </section>

    <div class="composer">
      <textarea rows="1" [(ngModel)]="draft" placeholder="Escribe tu pregunta"
        (keydown.enter)="$event.preventDefault(); send()" aria-label="Pregunta"></textarea>
      <button class="send" (click)="send()" [disabled]="loading() || !draft.trim()" aria-label="Enviar">
        <svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-3-7z"/></svg>
      </button>
    </div>
  `,
})
export class ChatComponent {
  private api = inject(ApiService);
  openLibrary = output<void>();
  msgs = signal<Msg[]>([]);
  loading = signal(false);
  open = signal('');
  draft = '';

  @ViewChild('scroller') scroller!: ElementRef<HTMLElement>;

  constructor() {
    effect(() => {
      this.msgs(); this.loading();
      setTimeout(() => this.scroller?.nativeElement.scrollTo({ top: 1e9, behavior: 'smooth' }));
    });
  }

  send() {
    const q = this.draft.trim();
    if (!q || this.loading()) return;
    const history: Turn[] = this.msgs().filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    this.msgs.update((l) => [...l, { role: 'user', text: q }]);
    this.draft = '';
    this.loading.set(true);
    this.api.chat(q, history).subscribe({
      next: (r) => { this.msgs.update((l) => [...l, { role: 'assistant', text: r.answer, sources: r.sources }]); this.loading.set(false); },
      error: () => { this.msgs.update((l) => [...l, { role: 'assistant', text: 'No pude completar la consulta. Revisa tu conexión e inténtalo de nuevo.', error: true }]); this.loading.set(false); },
    });
  }
}
