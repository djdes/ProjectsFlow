import { useEffect, useState } from 'react';
import { useContainer } from '@/infrastructure/di/container';
import type { PublicBoard } from '@/domain/public/PublicBoard';
import type { PublicRoadmap } from '@/domain/milestone/Milestone';

type State = {
  readonly status: 'loading' | 'ready' | 'notfound' | 'error';
  readonly board: PublicBoard | null;
  readonly roadmap: PublicRoadmap | null;
};

// Загрузка публичной доски и дорожной карты по slug через контейнер (Clean Arch).
// 404 → notfound (доска не опубликована/не существует — не различаем, так задумано).
export function usePublicBoard(slug: string): State {
  const { publicBoardRepository } = useContainer();
  const [state, setState] = useState<State>({ status: 'loading', board: null, roadmap: null });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', board: null, roadmap: null });
    Promise.all([
      publicBoardRepository.getBoard(slug),
      publicBoardRepository.getRoadmap(slug).catch(() => null),
    ])
      .then(([board, roadmap]) => {
        if (cancelled) return;
        setState(
          board
            ? { status: 'ready', board, roadmap }
            : { status: 'notfound', board: null, roadmap: null },
        );
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error', board: null, roadmap: null });
      });
    return () => {
      cancelled = true;
    };
  }, [publicBoardRepository, slug]);

  return state;
}
