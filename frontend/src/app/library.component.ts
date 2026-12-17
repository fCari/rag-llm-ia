import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { switchMap } from 'rxjs';
import { ApiService, DocItem } from './api.service';

const MAX_BYTES = 20 * 1024 * 1024;

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <section class="scroll">
      <form class="card" (submit)="$event.preventDefault(); save()">
        <h2>Nuevo documento</h2>
        <input [(ngModel)]="title" name="title" placeholder="Título" aria-label="Título">
        @if (file(); as f) {
          <div class="row">
            <span class="muted">{{ f.name }} · {{ (f.size / 1048576).toFixed(1) }} MB</span>
            <button type="button" class="ghost" (click)="file.set(null)">Quitar</button>
          </div>
        } @else {
          <textarea [(ngModel)]="text" name="text" rows="6" placeholder="Pega el contenido o carga un archivo PDF, .txt o .md" aria-label="Contenido"></textarea>
        }
        <div class="row">
          <label class="ghost file">Cargar archivo
            <input type="file" accept=".pdf,.txt,.md,application/pdf,text/plain" (change)="pick($event)" hidden>
          </label>
          <button class="primary" type="submit" [disabled]="busy() || !title.trim() || (!file() && !text.trim())">
            {{ busy() ? 'Subiendo…' : 'Indexar documento' }}
          </button>
        </div>
        @if (msg()) { <p class="note" [class.bad]="bad()">{{ msg() }}</p> }
      </form>

      <h3 class="sub">Documentos</h3>
      @for (d of docs(); track d.docId) {
        <div class="doc">
          <div>
            <strong>{{ d.title }}</strong>
            <small [style.color]="d.status === 'failed' ? 'var(--danger)' : ''">{{ statusText(d) }} · {{ d.createdAt | date: 'd MMM y' }}</small>
          </div>
          <div class="row">
            @if (d.status !== 'uploading') {
              <button class="ghost" (click)="open(d)">Ver</button>
            }
            <button class="del" (click)="remove(d)" [attr.aria-label]="'Eliminar ' + d.title">
              <svg viewBox="0 0 24 24"><path d="M6 7h12l-1 13H7zM9 4h6l1 2H8z"/></svg>
            </button>
          </div>
        </div>
      } @empty {
        <p class="muted">Aún no hay documentos. Indexa el primero para empezar a consultar.</p>
      }
    </section>
  `,
})
export class LibraryComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  docs = signal<DocItem[]>([]);
  file = signal<File | null>(null);
  busy = signal(false);
  msg = signal('');
  bad = signal(false);
  title = '';
  text = '';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit() { this.load(); }
  ngOnDestroy() { clearTimeout(this.timer); }

  load() {
    this.api.docs().subscribe({
      next: (r) => { this.docs.set(r.docs); this.poll(); },
      error: () => this.note('No se pudo cargar la biblioteca.', true),
    });
  }

  // Mientras haya documentos en proceso (y recientes) se consulta el estado cada 3 s
  private poll() {
    clearTimeout(this.timer);
    const pending = this.docs().some((d) =>
      (d.status === 'uploading' || d.status === 'processing') && Date.now() - Date.parse(d.createdAt) < 10 * 60_000);
    if (pending) this.timer = setTimeout(() => this.load(), 3000);
  }

  statusText(d: DocItem) {
    switch (d.status) {
      case 'uploading': return 'Subiendo…';
      case 'processing': return 'Procesando…';
      case 'failed': return d.error || 'Error al procesar';
      default: return `${d.chunks ?? 0} fragmentos`;
    }
  }

  pick(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (f.size > MAX_BYTES) { this.note('El archivo supera 20 MB.', true); return; }
    this.file.set(f);
    if (!this.title) this.title = f.name.replace(/\.[^.]+$/, '');
  }

  save() {
    const f = this.file() ?? new File([this.text], 'texto.txt', { type: 'text/plain' });
    if (f.size > MAX_BYTES) { this.note('El contenido supera 20 MB.', true); return; }
    this.busy.set(true);
    this.api.prepareUpload(this.title.trim(), f.name).pipe(
      switchMap((r) => this.api.putFile(r.uploadUrl, f, r.contentType)),
    ).subscribe({
      next: () => {
        this.note('Documento subido. Se está procesando; puedes seguir usando la app.', false);
        this.title = ''; this.text = ''; this.file.set(null); this.busy.set(false); this.load();
      },
      error: (e) => { this.note(e?.error?.error ?? 'No se pudo subir el documento.', true); this.busy.set(false); this.load(); },
    });
  }

  open(d: DocItem) {
    this.api.docUrl(d.docId).subscribe({
      next: (r) => window.open(r.url, '_blank', 'noopener'),
      error: () => this.note('No se pudo abrir el documento.', true),
    });
  }

  remove(d: DocItem) {
    this.api.removeDoc(d.docId).subscribe({ next: () => this.load(), error: () => this.note('No se pudo eliminar el documento.', true) });
  }

  private note(m: string, bad: boolean) { this.msg.set(m); this.bad.set(bad); }
}
