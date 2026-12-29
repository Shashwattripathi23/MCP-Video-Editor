import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { timelineSchema } from '@video-editor/protocol';
import { createTimeline, type Timeline } from '@video-editor/timeline';

/** The only writer of the project file. Edits run one at a time. */
export class ProjectStore {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<(timeline: Timeline) => void>();

  private constructor(
    private readonly file: string,
    private timeline: Timeline,
  ) {}

  /** A missing file starts an empty project; an unreadable one is an error, never overwritten. */
  static async open(file: string): Promise<ProjectStore> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return new ProjectStore(file, createTimeline());
    }
    return new ProjectStore(file, timelineSchema.parse(JSON.parse(raw)));
  }

  get current(): Timeline {
    return this.timeline;
  }

  subscribe(listener: (timeline: Timeline) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Saves before publishing, so nothing is shown that is not on disk. */
  apply(command: (timeline: Timeline) => Timeline): Promise<Timeline> {
    const result = this.queue.then(async () => {
      const next = command(this.timeline);
      await this.save(next);
      this.timeline = next;
      for (const listener of this.listeners) listener(next);
      return next;
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async save(timeline: Timeline): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    await writeFile(temp, `${JSON.stringify(timeline, null, 2)}\n`, 'utf8');
    await rename(temp, this.file);
  }
}
