export interface IReviewFace {
  faceId: string;
  assetId: string;
  currentPersonId: string | null;
  suggestedPersonId: string | null;
  suggestedName: string | null;
  secondPersonId: string | null;
  secondName: string | null;
  secondDistance: number | null;
  distance: number | null;
  capturedAt: string | null;
  w: number | null;
  h: number | null;
  x1: number | null;
  y1: number | null;
  x2: number | null;
  y2: number | null;
  excluded?: boolean;
  status?: string | null;
}

export interface IReviewGroupBreakdown {
  personId: string;
  name: string;
  n: number;
}

export interface IReviewGroup {
  clusterId: string;
  size: number;
  majority: number;
  withSuggestion: number;
  excluded: number;
  noSuggestion: number;
  majorityPersonId: string | null;
  majorityName: string | null;
  majorityShare: number;
  bestDistance: number | null;
  breakdown: IReviewGroupBreakdown[];
  rep: { faceId: string; assetId: string; distance: number | null } | null;
  previewFaces?: { faceId: string; assetId: string }[];
}

export interface IReviewLog {
  id: number;
  ts: string;
  action: string;
  faceId: string;
  assetId: string | null;
  fromPersonId: string | null;
  toPersonId: string | null;
  fromName: string | null;
  toName: string | null;
  distance: number | null;
  ok: number;
  error: string | null;
  undoneAt: string | null;
  undoable: boolean;
}

export interface INamedPerson {
  id: string;
  name: string;
  hidden: boolean;
}

export interface IScanProgress {
  running: boolean;
  scanned: number;
  stored: number;
  done: boolean;
  error?: string;
  startedAt?: string;
  updatedAt?: string | null;
}
