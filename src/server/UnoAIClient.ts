import { BaseClient } from "redux-mc/server";
import { ClientAppAction } from "redux-mc/util";

import * as Uno from "../spec";
import type { UnoServer } from "./UnoServer";

function getPreferredColor(l2: Uno.L2.State) {
  const counts: Map<Uno.Color, number> = new Map();
  for (const card of l2.hand) {
    if (card.color === "black") continue;
    const count = counts.get(card.color) || 0;
    counts.set(card.color, count + 1);
  }
  const colors = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);

  // default to red
  return colors[0] || "red";
}

export default class UnoAIClient extends BaseClient<Uno.Spec> {
  public readonly isHuman = false;

  protected override supportsBatching: boolean = false;

  private turnInProgress = false;
  private oldL1State: Uno.L1.State | null = null;

  private closed = false;
  private pauses = new Map<ReturnType<typeof setTimeout>, (completed: boolean) => void>();

  public constructor(
    private readonly server: UnoServer,
    public readonly n: number,
    restored = false
  ) {
    super(server, "ai-" + n, restored);
  }

  public connect() {
    this.store.addClient(this);
    this.startHandshake([Uno.L3.actions.setName("AI " + (this.n + 1))]);
  }

  public disconnect() {
    this.store.removeClient(this);
  }

  public override doSend(action: ClientAppAction<Uno.Spec>): void {
    const l1 = this.store.getL1State();
    const didReset = action.type === Uno.L1.actions.resetGame.type;

    if (!didReset && this.oldL1State && l1.turnCount === this.oldL1State.turnCount) {
      return;
    }
    this.oldL1State = l1;

    const target = l1.lastPlayBy && l1.players[l1.lastPlayBy];
    if (Uno.rules.canCalloutUno(l1, this.id) && target && target.cards === 1) {
      this.run(
        this.pause(Math.random() * 4000).then((completed) => {
          if (!completed) return;
          const newL1 = this.store.getL1State();

          // ignore callouts from previous turns
          if (newL1.turnCount !== l1.turnCount) return;

          // don't call yourself out :facepalm:
          if (l1.lastPlayBy !== this.id) {
            this.dispatch(Uno.Req.actions.calloutUno());
          }
        })
      );
    }

    if (this.isTurn(l1) || Uno.rules.canPlayAny(l1, this.store.getL2State(this.id), false)) {
      this.run(this.takeTurn());
    }

    this.oldL1State = l1;
  }

  public override close() {
    this.closed = true;
    for (const [timeout, resolve] of this.pauses) {
      clearTimeout(timeout);
      resolve(false);
    }
    this.pauses.clear();
  }

  public resumeTurn() {
    if (this.isTurn()) this.run(this.takeTurn());
  }

  private run(task: Promise<void>) {
    task.catch((error) => this.server.reportError(error));
  }

  private pause(ms: number) {
    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        this.pauses.delete(timeout);
        resolve(!this.closed);
      }, ms);
      this.pauses.set(timeout, resolve);
    });
  }

  private takeTurn = async () => {
    const play = async () => {
      const l1 = this.store.getL1State();
      const l2 = this.store.getL2State(this.id);
      let didPlay = false;

      for (const card of l2.hand) {
        if (Uno.rules.canPlay(card.id, l1, l2, this.isTurn())) {
          await this.playCard(card, l2);
          didPlay = true;
          break;
        }
      }

      if (this.isTurn()) {
        if (!didPlay) {
          if (!(await this.pause(Math.random() * 300 + 300))) return;
          this.dispatch(Uno.Req.actions.drawCard());
        }

        await play();
      }
    };

    if (this.turnInProgress || this.closed) return;

    this.turnInProgress = true;
    try {
      if (await this.pause(Math.random() * 300 + 700)) await play();
    } finally {
      this.turnInProgress = false;
    }
  };

  private async playCard(card: Uno.Card, l2: Uno.L2.State) {
    if (l2.hand.length === 2) {
      // don't wait for this -- it will race against the next timeout
      this.run(
        this.pause(Math.random() ** 5 * 5000).then((completed) => {
          if (completed) this.dispatch(Uno.Req.actions.callUno());
        })
      );
    }

    if (!(await this.pause(Math.random() * 300 + 700))) return;

    if (card.value === "draw4" || card.value === "wild") {
      const color = getPreferredColor(l2);
      this.dispatch(Uno.Req.actions.playCard({ cardId: card.id, color }));
    } else {
      this.dispatch(Uno.Req.actions.playCard({ cardId: card.id }));
    }
  }

  private isTurn(l1: Uno.L1.State | null = this.store.getL1State()) {
    // It keeps its turn when it leaves, but must not go on playing it.
    if (!l1 || this.closed) return false;
    if (l1.status !== Uno.L1.GameStatus.Started) return false;
    return l1.currentPlayer === this.id;
  }
}
