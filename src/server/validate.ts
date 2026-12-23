import { Action } from "redux-mc/util";

import * as Uno from "../spec";

const rules = Uno.L1.initialState().rules;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Whether an action from a client has a known type and the payload that goes with it. */
export function isValidAction(action: Action) {
  const { kind, type, payload } = action;
  if (kind === "L3") {
    if (type === Uno.L3.actions.setName.type) return typeof payload === "string";
    return (
      type === Uno.L3.actions.requestTurnOrder.type &&
      (payload === null || (Array.isArray(payload) && payload.every((id) => typeof id === "string")))
    );
  }
  if (kind !== "Req") return false;
  switch (type) {
    case Uno.Req.actions.updateRules.type:
      return (
        isRecord(payload) &&
        Object.entries(payload).every(([name, value]) => {
          if (!Object.prototype.hasOwnProperty.call(rules, name)) return false;
          const rule = rules[name as keyof Uno.L1.Rules];
          if (typeof rule === "boolean") return typeof value === "boolean";
          if (typeof value !== "number" || !Number.isSafeInteger(value)) return false;
          // AI counts aren't clamped by the shared game rules.
          return name !== "aiCount" || (value >= 0 && value <= 10);
        })
      );
    case Uno.Req.actions.playCard.type:
      return (
        isRecord(payload) &&
        Number.isSafeInteger(payload.cardId) &&
        (payload.color === undefined || ["red", "yellow", "green", "blue"].some((color) => color === payload.color))
      );
    case Uno.Req.actions.resetGame.type:
      return isRecord(payload) && typeof payload.shufflePlayers === "boolean";
    case Uno.Req.actions.drawCard.type:
    case Uno.Req.actions.resetScores.type:
    case Uno.Req.actions.callUno.type:
    case Uno.Req.actions.calloutUno.type:
      return true;
    default:
      return false;
  }
}
