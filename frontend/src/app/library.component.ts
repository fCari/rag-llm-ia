import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { ApiService, DocItem } from './api.service';

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <section class="scroll">
      <form class="card" (submit)="$event.preventDefault(); save()">
        <h2>Nuevo documento</h2>
        <input [(ngModel)]="title" name="title" placeholder="Título" aria-label="Título">
        <textarea [(ngModel)]="text" name="text" rows="6" placeholder="Pega el contenido o carga un archivo .txt / .md" aria-label="Contenido"></textarea>
        <div class="row">
          <label class="ghost file">Cargar archivo
            <input type="file" accept=".txt,.md,text/plain" (change)="pick($event)" hidden>
          </label>
          <button class="primary" type="submit" [disabled]="busy() || !title.trim() || !text.trim()">
            {{ busy() ? 'Indexando…' : 'Indexar documento' }}
          </button>
        </div>
        @if (msg()) { <p class="note" [class.bad]="bad()">{{ msg() }}</p> }
      </form>

      <h3 class="sub">Documentos indexados</h3>
      @for (d of docs(); track d.docId) {
        <div class="doc">
          <div>
            <strong>{{ d.title }}</strong>
            <small>{{ d.chunks }} fragmentos · {{ d.createdAt | date: 'd MMM y' }}</small>
          </div>
          <button class="del" (click)="remove(d)" [attr.aria-label]="'Eliminar ' + d.title">
            <svg viewBox="0 0 24 24"><path d="M6 7h12l-1 13H7zM9 4h6l1 2H8z"/></svg>
          </button>
        </div>
      } @empty {
        <p class="muted">Aún no hay documentos. Indexa el primero para empezar a consultar.</p>
      }
    </section>
  `,
})
export class LibraryComponent implements OnInit {
  private api = inject(ApiService);
  docs = signal<DocItem[]>([]);
  busy = signal(false);
  msg = signal('');
  bad = signal(false);
  title = '';
  text = '';

  ngOnInit() { this.load(); }

  load() { this.api.docs().subscribe({ next: (r) => this.docs.set(r.docs), error: () => this.note('No se pudo cargar la biblioteca.', true) }); }

  pick(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    f.text().then((t) => { this.text = t; if (!this.title) this.title = f.name.replace(/\.[^.]+$/, ''); });
  }

  save() {
    this.busy.set(true);
    this.api.addDoc(this.title, this.text).subscribe({
      next: (r) => { this.note(`Documento indexado en ${r.chunks} fragmentos.`, false); this.title = ''; this.text = ''; this.busy.set(false); this.load(); },
      error: () => { this.note('No se pudo indexar. Revisa el tamaño del texto e inténtalo de nuevo.', true); this.busy.set(false); },
    });
  }

  remove(d: DocItem) {
    this.api.removeDoc(d.docId).subscribe({ next: () => this.load(), error: () => this.note('No se pudo eliminar el documento.', true) });
  }

  private note(m: string, bad: boolean) { this.msg.set(m); this.bad.set(bad); }
}
