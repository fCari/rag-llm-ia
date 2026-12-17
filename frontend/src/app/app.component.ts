import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from './api.service';
import { ChatComponent } from './chat.component';
import { LibraryComponent } from './library.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule, ChatComponent, LibraryComponent],
  template: `
    <header class="top">
      <span class="logo" aria-hidden="true"></span>
      <div>
        <h1>Neon RAG</h1>
        <p>Responde desde tus documentos</p>
      </div>
      @if (api.authed()) { <button class="ghost" style="margin-left:auto" (click)="api.logout()">Salir</button> }
    </header>

    @if (!api.authed()) {
      <main>
        <section class="scroll">
          <form class="card" (submit)="$event.preventDefault(); enter()">
            <h2>Acceso</h2>
            <p class="muted">Ingresa la clave de acceso de la API.</p>
            <input type="password" [(ngModel)]="key" name="key" placeholder="Clave de acceso" autocomplete="current-password" aria-label="Clave de acceso">
            <button class="primary" type="submit" [disabled]="busy() || !key.trim()">{{ busy() ? 'Verificando…' : 'Entrar' }}</button>
            @if (err()) { <p class="note bad">{{ err() }}</p> }
          </form>
        </section>
      </main>
    } @else {
      <main>
        @if (tab() === 'chat') { <app-chat (openLibrary)="tab.set('library')" /> }
        @else { <app-library /> }
      </main>

      <nav class="tabs" aria-label="Secciones">
        <button [class.on]="tab() === 'chat'" (click)="tab.set('chat')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>Consultar
        </button>
        <button [class.on]="tab() === 'library'" (click)="tab.set('library')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4v16H5zM11 4h4v16h-4zM17 6l3 .8-3.6 13.2-3-.8z"/></svg>Biblioteca
        </button>
      </nav>
    }
  `,
})
export class AppComponent {
  api = inject(ApiService);
  tab = signal<'chat' | 'library'>('chat');
  key = '';
  busy = signal(false);
  err = signal('');

  enter() {
    this.busy.set(true);
    this.err.set('');
    this.api.login(this.key.trim()).subscribe({
      next: () => { this.key = ''; this.busy.set(false); },
      error: () => { this.err.set('Clave incorrecta o API no disponible.'); this.busy.set(false); },
    });
  }
}
