import { Component, signal } from '@angular/core';
import { ChatComponent } from './chat.component';
import { LibraryComponent } from './library.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ChatComponent, LibraryComponent],
  template: `
    <header class="top">
      <span class="logo" aria-hidden="true"></span>
      <div>
        <h1>Neon RAG</h1>
        <p>Responde desde tus documentos</p>
      </div>
    </header>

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
  `,
})
export class AppComponent {
  tab = signal<'chat' | 'library'>('chat');
}
