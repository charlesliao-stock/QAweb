/**
 * 提案視窗當場填審核表（v1.89.63，Q1 A；v1.89.67 照示意圖重做版式）：
 * 制定／修訂／廢止提案 Modal 內的確認事項區（02 區）。
 *
 * 與審核作業 wizard 第 2 關同一組顯示規則（群組＋類別專屬／共通徽章、子項目往右
 * 偏 4 字元、必要項目不可勾不適用、列級簽名欄民眾手寫存圖），計分與 wizard
 * 共用 proposalChecklistProgress，兩邊永遠一致。
 * - v1.89.69，問題 2：展開後本體照「發起修訂 Modal：02 審核表確認事項」
 *   示意圖重做——分組標頭改「{分組} · 類別專屬／共通確認項目」行內寫法
 *   （不再用徽章 pill）、勾選列沿用 .review-wizard-check-btn／.review-wizard-box
 *   （capa.css 已解除 .my-review-page 作用域，提案 Modal 內亦生效）、
 *   不適用列加 na 淡化、不適用按鈕改小尺寸、子項目往右偏 4 字元、
 *   簽名欄維持姓名輸入框＋手寫板；邏輯與計分不變，與 wizard 共用。
 * - v1.89.67，Q6 B：廢止亦顯示確認事項區（推翻 v1.89.63 Q4 B 廢止不填確認事項；
 *   廢止無專家區，但確認事項仍要填）；審閱不顯示（Q5 B：維持現況）。
 * - 顯示項目依文件類別／指標自審核表設定矩陣帶出，只顯示該類別有的分組
 *   （Q3 B／Q4 B：文件跟指標共用同一套矩陣，依設定分組顯示）；
 *   「不適用」只在設定可為不適用時出現（追加規則，必要項目永不出現）。
 * - 手寫簽名板沿用 v1.89.60 做法：等比降解析度至最寬 480px 存 PNG data URL，
 *   單張上限 200KB（見 documents.REVIEW_SIGNATURE_IMAGE_MAX_BYTES；超限由
 *   建案正規化／updateReviewFormState 擋下）。
 * - 本元件為受控元件：狀態由提案 Modal 持有，送出時一併寫入案件
 *   （formChecklist／formSignatures／publicSignature）。
 */
import { useRef, useState } from "react";
// v1.89.69，問題 2：本元件渲染 .review-wizard-* 勾選／簽名板樣式（capa.css），
// 由元件自帶 import，文件頁與指標頁皆生效（指標頁本身不 import capa.css）。
import "./capa/capa.css";
import { fitSignatureDimensions } from "../lib/documents";
import {
  REQUIRED_CHECK_ITEM_IDS,
  isPublicSignatureNotApplicable,
  isRowSignatureNotApplicable,
  toggleChecklistNotApplicable,
  type PublicSignatureState,
  type ReviewFormCheckItem,
} from "../lib/reviewFormWizard";
import { maskName } from "../lib/mask";
import type {
  ReviewFormChecklistItemState,
  ReviewFormSignatureState,
} from "../lib/reviewCases";

/** 依顯示項目建初始勾選狀態（父項＋子項目皆未勾選、未標不適用）。 */
export function buildInitialProposalChecklist(
  items: ReviewFormCheckItem[],
): ReviewFormChecklistItemState[] {
  const rows: ReviewFormChecklistItemState[] = [];
  for (const item of items) {
    rows.push({ id: item.id, checked: false, notApplicable: false });
    for (const sub of item.subItems ?? []) {
      rows.push({ id: sub.id, checked: false, notApplicable: false });
    }
  }
  return rows;
}

export function emptyProposalPublicSignature(): PublicSignatureState {
  return {
    readerName: "",
    readDate: "",
    contentUnderstood: false,
    wordingUnderstood: false,
    signerName: "",
    method: "打字",
    signedAt: new Date().toISOString().slice(0, 10),
  };
}

/** 手寫簽名板（民眾簽名用；與 MyReviewPage.SignaturePad 同一做法：畫完一筆
 * 回傳降解析度後的 PNG data URL，最寬 480px；清除時回傳 ""）。 */
function SignaturePad({
  onDrawn,
  onClear,
  onCapture,
}: {
  onDrawn: () => void;
  onClear: () => void;
  onCapture?: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const drawnRef = useRef(false);

  const posOf = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };
  /** 取手寫圖（等比降解析度至最寬 480px 再存，避免 Firestore 單筆過大）。 */
  const capture = () => {
    const canvas = canvasRef.current;
    if (!canvas || !drawnRef.current) return;
    const target = fitSignatureDimensions(canvas.width, canvas.height, 480);
    if (target.width === canvas.width) {
      onCapture?.(canvas.toDataURL("image/png"));
      return;
    }
    const off = document.createElement("canvas");
    off.width = target.width;
    off.height = target.height;
    const ctx = off.getContext("2d");
    if (!ctx) {
      onCapture?.(canvas.toDataURL("image/png"));
      return;
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.drawImage(canvas, 0, 0, off.width, off.height);
    onCapture?.(off.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    drawnRef.current = false;
    onClear();
    onCapture?.("");
  };
  return (
    <div>
      <canvas
        ref={canvasRef}
        className="review-wizard-sig-canvas"
        width={640}
        height={130}
        onPointerDown={(event) => {
          drawingRef.current = true;
          lastRef.current = posOf(event);
          (event.target as HTMLCanvasElement).setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drawingRef.current) return;
          const canvas = canvasRef.current;
          const ctx = canvas?.getContext("2d");
          const last = lastRef.current;
          if (!canvas || !ctx || !last) return;
          const next = posOf(event);
          ctx.strokeStyle = "#1b2422";
          ctx.lineWidth = 2.2;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(last.x, last.y);
          ctx.lineTo(next.x, next.y);
          ctx.stroke();
          lastRef.current = next;
          if (!drawnRef.current) {
            drawnRef.current = true;
            onDrawn();
          }
        }}
        onPointerUp={() => {
          drawingRef.current = false;
          capture();
        }}
        onPointerCancel={() => {
          drawingRef.current = false;
        }}
        onPointerLeave={() => {
          drawingRef.current = false;
        }}
      />
      <div className="review-wizard-sig-tools">
        <span>以滑鼠或手指簽名，或用上方打字輸入</span>
        <button type="button" className="button button-outline button-sm" onClick={clear}>
          清除重簽
        </button>
      </div>
    </div>
  );
}

export function ProposalReviewFormSection({
  items,
  checklist,
  onChecklistChange,
  signatures,
  onSignaturesChange,
  publicSignatureNeeded,
  publicSignature,
  onPublicSignatureChange,
  done,
  total,
  open,
  onToggleOpen,
  /** 適用設定說明（例：「照護標準／專科」「衛教教材」「護理指標／結構類」）。 */
  contextLabel,
  /** v1.89.73：送出遺漏定位——等於此 id 的列加紅框（`proposal-check-<單位 id>`）。 */
  highlightId,
}: {
  items: ReviewFormCheckItem[];
  checklist: ReviewFormChecklistItemState[];
  onChecklistChange: (next: ReviewFormChecklistItemState[]) => void;
  signatures: ReviewFormSignatureState[];
  onSignaturesChange: (next: ReviewFormSignatureState[]) => void;
  publicSignatureNeeded: boolean;
  publicSignature: PublicSignatureState | null;
  onPublicSignatureChange: (next: PublicSignatureState) => void;
  done: number;
  total: number;
  open: boolean;
  onToggleOpen: () => void;
  contextLabel?: string;
  highlightId?: string;
}) {
  // 列級簽名欄改簽中（有已存圖者按「改簽」後顯示手寫板，舊圖保留至新圖畫好）。
  const [sigFieldEditing, setSigFieldEditing] = useState<string[]>([]);
  const stateById = new Map(checklist.map((row) => [row.id, row]));
  const sigById = new Map(signatures.map((sig) => [sig.fieldId, sig]));

  const toggleChecklist = (id: string) => {
    const row = stateById.get(id);
    if (!row) {
      onChecklistChange([...checklist, { id, checked: true, notApplicable: false }]);
      return;
    }
    onChecklistChange(
      checklist.map((entry) =>
        entry.id === id ? { ...entry, checked: !entry.checked } : entry,
      ),
    );
  };
  // v1.89.75：父項切不適用時全部子項跟著變（共用 toggleChecklistNotApplicable，
  // 與 wizard 同一行為）；取消時子項恢復未勾選、未不適用。
  const toggleNotApplicable = (id: string) => {
    onChecklistChange(toggleChecklistNotApplicable(items, checklist, id));
  };
  const updateSigField = (fieldId: string, patch: Partial<ReviewFormSignatureState>) => {
    const row = sigById.get(fieldId);
    if (!row) {
      onSignaturesChange([
        ...signatures,
        {
          fieldId,
          signerName: "",
          signedAt: new Date().toISOString().slice(0, 10),
          imageDataUrl: "",
          ...patch,
        },
      ]);
      return;
    }
    onSignaturesChange(
      signatures.map((entry) =>
        entry.fieldId === fieldId ? { ...entry, ...patch } : entry,
      ),
    );
  };
  const clearSigField = (fieldId: string) => {
    onSignaturesChange(signatures.filter((entry) => entry.fieldId !== fieldId));
    setSigFieldEditing((current) => current.filter((id) => id !== fieldId));
  };
  const updatePublic = (patch: Partial<PublicSignatureState>) => {
    const base = publicSignature ?? emptyProposalPublicSignature();
    onPublicSignatureChange({
      ...base,
      ...patch,
      signedAt: new Date().toISOString().slice(0, 10),
    });
  };
  const sig = publicSignature ?? emptyProposalPublicSignature();

  const groups: { group: string; items: ReviewFormCheckItem[] }[] = [];
  for (const field of items) {
    const found = groups.find((entry) => entry.group === field.group);
    if (found) found.items.push(field);
    else groups.push({ group: field.group, items: [field] });
  }

  return (
    <div className="form-field proposal-section">
      <div className="proposal-section-head">
        <h3>02 審核表確認事項</h3>
        <span className="proposal-section-count">
          {done}／{total} 已完成
        </span>
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={onToggleOpen}
          aria-expanded={open}
        >
          {open ? "收合確認事項" : "展開確認事項"}
        </button>
      </div>
      {open && (
        <>
          <p className="settings-note">
            {contextLabel
              ? `依『${contextLabel}』適用設定載入；項目、內容與必要性同步設定。`
              : "依適用設定載入；項目、內容與必要性同步設定。"}
            <span className="proposal-section-note-right">
              設定頁新增／停用後依新設定呈現。
            </span>
          </p>
          <p className="settings-note">
            大綱與編排依送審項目而不同；字型、參考資料、內容、圖／影音來源為共通項目
            （衛教教材的內容多一項民眾表面效度）。只列出與本文件類別相關的確認項目，
            全部勾選完才能送出。非必要項目可勾「不適用」（只有審核表設定有設可為不適用
            的項目才出現「不適用」選項）；必要項目（內容正確、簡潔、流暢；
            衛教教材民眾表面效度）不可勾不適用。列級簽名欄為民眾手寫簽名（必填、計進度，
            手寫圖存檔）。
          </p>
          {groups.map((group) => {
            const kinds = new Set(group.items.map((entry) => entry.kind));
            // v1.89.69，問題 2：示意圖分組標頭行內寫法——「大綱 · 類別專屬」、
            // 「內容 · 共通確認項目」；混合分組標「混合」。
            const kindLabel =
              kinds.size === 1
                ? kinds.has("common")
                  ? "共通確認項目"
                  : "類別專屬"
                : "混合";
            return (
              <div key={group.group}>
                <p className="review-wizard-group-title">
                  {group.group} · {kindLabel}
                </p>
                {group.items.map((field) => {
                  const state = stateById.get(field.id);
                  const checked = state?.checked ?? false;
                  const notApplicable = state?.notApplicable ?? false;
                  const required = REQUIRED_CHECK_ITEM_IDS.includes(field.id);
                  return (
                    <div
                      key={field.id}
                      id={`proposal-check-${field.id}`}
                      className={highlightId === `proposal-check-${field.id}` ? "proposal-missing" : undefined}
                    >
                      <div
                        className={`review-wizard-check${notApplicable ? " na" : ""}`}
                      >
                        <button
                          type="button"
                          className="review-wizard-check-btn"
                          disabled={notApplicable}
                          onClick={() => toggleChecklist(field.id)}
                          aria-pressed={checked}
                          aria-label={field.text}
                        >
                          <span className="review-wizard-box">{checked ? "✓" : ""}</span>
                          <span>
                            {field.text}
                            {required ? (
                              <span className="proposal-required">必要</span>
                            ) : (
                              ""
                            )}
                            {notApplicable ? "（不適用）" : ""}
                          </span>
                        </button>
                        {!required && field.canBeNotApplicable !== false && (
                          <button
                            type="button"
                            className="button button-outline button-sm"
                            onClick={() => toggleNotApplicable(field.id)}
                            aria-pressed={notApplicable}
                            title={notApplicable ? "取消不適用" : "本項不適用"}
                          >
                            {notApplicable ? "取消不適用" : "不適用"}
                          </button>
                        )}
                      </div>
                      {(field.subItems ?? []).map((sub) => {
                        const subState = stateById.get(sub.id);
                        const subChecked = subState?.checked ?? false;
                        // v1.89.75：父項不適用時子項跟著不適用（灰階、不可勾選）。
                        const subNotApplicable =
                          (subState?.notApplicable ?? false) || notApplicable;
                        return (
                          <div
                            key={sub.id}
                            id={`proposal-check-${sub.id}`}
                            className={`review-wizard-check review-wizard-subcheck${subNotApplicable ? " na" : ""}${highlightId === `proposal-check-${sub.id}` ? " proposal-missing" : ""}`}
                          >
                            <button
                              type="button"
                              className="review-wizard-check-btn"
                              disabled={subNotApplicable}
                              onClick={() => toggleChecklist(sub.id)}
                              aria-pressed={subChecked}
                              aria-label={sub.text}
                            >
                              <span className="review-wizard-box">{subChecked ? "✓" : ""}</span>
                              <span>
                                {sub.text}
                                {subNotApplicable ? "（不適用）" : ""}
                              </span>
                            </button>
                            {sub.canBeNotApplicable !== false && (
                              <button
                                type="button"
                                className="button button-outline button-sm"
                                disabled={notApplicable}
                                onClick={() => toggleNotApplicable(sub.id)}
                                aria-pressed={subNotApplicable}
                                title={subNotApplicable ? "取消不適用" : "本項不適用"}
                              >
                                {subNotApplicable ? "取消不適用" : "不適用"}
                              </button>
                            )}
                          </div>
                        );
                      })}
                      {(field.signatureFields ?? []).map((sigField) => {
                        const saved = sigById.get(sigField.id);
                        const hasImage = Boolean(saved?.imageDataUrl);
                        const editing = sigFieldEditing.includes(sigField.id);
                        // v1.89.74：父項勾不適用或子項目全部勾不適用時，本欄不適用
                        // （不計進度、不進遺漏清單、不顯示必填／尚未簽名）；取消不適用
                        // 後恢復必填。
                        const sigNotApplicable = isRowSignatureNotApplicable(
                          items,
                          checklist,
                          field.id,
                        );
                        return (
                          <div
                            key={sigField.id}
                            id={`proposal-check-${sigField.id}`}
                            className={`review-wizard-sig-field${sigNotApplicable ? " review-wizard-dim" : ""}${!sigNotApplicable && highlightId === `proposal-check-${sigField.id}` ? " proposal-missing" : ""}`}
                          >
                            <p className="review-wizard-group-title">
                              {sigNotApplicable
                                ? `${sigField.title}（不適用）`
                                : `${sigField.title}（民眾簽名・必填）`}
                              {!sigNotApplicable &&
                                (notApplicable
                                  ? "（父項不適用）"
                                  : hasImage
                                    ? "・✓ 已簽名"
                                    : "・尚未簽名")}
                            </p>
                            {hasImage && !editing ? (
                              <>
                                <img
                                  className="review-wizard-sig-image"
                                  src={saved?.imageDataUrl}
                                  alt={`${sigField.title}手寫簽名`}
                                />
                                <p className="settings-note">
                                  簽名人：
                                  {saved?.signerName ? maskName(saved.signerName) : "（未填姓名）"}
                                  ・簽屬日 {saved?.signedAt || "—"}
                                </p>
                              </>
                            ) : (
                              <>
                                <label className="form-field">
                                  簽名人姓名（民眾）
                                  <input
                                    className="text-input"
                                    value={saved?.signerName ?? ""}
                                    onChange={(event) =>
                                      updateSigField(sigField.id, {
                                        signerName: event.target.value,
                                      })
                                    }
                                    placeholder="請輸入民眾姓名"
                                  />
                                </label>
                                <SignaturePad
                                  onDrawn={() => {}}
                                  onClear={() =>
                                    updateSigField(sigField.id, { imageDataUrl: "" })
                                  }
                                  onCapture={(dataUrl) =>
                                    updateSigField(sigField.id, {
                                      imageDataUrl: dataUrl,
                                      signedAt: new Date().toISOString().slice(0, 10),
                                    })
                                  }
                                />
                                <p className="review-wizard-sign-note">
                                  {sigNotApplicable
                                    ? "本欄不適用，不計入進度。"
                                    : "以滑鼠或手指在上方簽名；簽屬日為送出當日，自動帶入。簽名圖會存檔（已降解析度），清除後進度退回未完成。"}
                                </p>
                              </>
                            )}
                            <div className="capa-action-bar">
                              {hasImage && !editing && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setSigFieldEditing((current) => [...current, sigField.id])
                                  }
                                >
                                  改簽
                                </button>
                              )}
                              {editing && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() =>
                                    setSigFieldEditing((current) =>
                                      current.filter((id) => id !== sigField.id),
                                    )
                                  }
                                >
                                  取消改簽
                                </button>
                              )}
                              {hasImage && (
                                <button
                                  type="button"
                                  className="button button-outline"
                                  onClick={() => clearSigField(sigField.id)}
                                >
                                  清除簽名
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {publicSignatureNeeded && (
            <div
              id="proposal-check-public"
              className={
                isPublicSignatureNotApplicable(checklist)
                  ? "review-wizard-dim"
                  : highlightId === "proposal-check-public"
                    ? "proposal-missing"
                    : undefined
              }
            >
              <p className="review-wizard-group-title">
                {isPublicSignatureNotApplicable(checklist)
                  ? "民眾簽名（不適用）"
                  : "民眾簽名（衛教教材・必填）"}
              </p>
              {isPublicSignatureNotApplicable(checklist) && (
                <p className="settings-note">民眾表面效度已標不適用，民眾簽名不計入進度。</p>
              )}
              <p className="settings-note">
                民眾閱讀後對教材內容、字義能了解，並於下方簽名。打字輸入姓名即可；
                簽屬日為送出當日，自動帶入。
              </p>
              <div className="review-wizard-check">
                <button
                  type="button"
                  className="review-wizard-check-btn"
                  onClick={() => updatePublic({ contentUnderstood: !sig.contentUnderstood })}
                  aria-pressed={sig.contentUnderstood}
                >
                  <span className="review-wizard-box">{sig.contentUnderstood ? "✓" : ""}</span>
                  <span>教材內容能了解。</span>
                </button>
              </div>
              <div className="review-wizard-check">
                <button
                  type="button"
                  className="review-wizard-check-btn"
                  onClick={() => updatePublic({ wordingUnderstood: !sig.wordingUnderstood })}
                  aria-pressed={sig.wordingUnderstood}
                >
                  <span className="review-wizard-box">{sig.wordingUnderstood ? "✓" : ""}</span>
                  <span>教材字義能了解。</span>
                </button>
              </div>
              <label className="form-field">
                民眾簽名（打字輸入姓名）
                <input
                  className="text-input"
                  value={sig.signerName}
                  onChange={(event) =>
                    updatePublic({ signerName: event.target.value, method: "打字" })
                  }
                  placeholder="打字簽名：輸入民眾姓名"
                />
              </label>
            </div>
          )}
          <p className="settings-note">
            項目依審核表設定當前生效的設定載入，不固定使用預設清單；必要項目不可勾選
            不適用；設定有簽名欄時，簽名欄也一併顯示。
          </p>
        </>
      )}
    </div>
  );
}
