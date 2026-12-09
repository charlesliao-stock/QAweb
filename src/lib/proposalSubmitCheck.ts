/**
 * 提案視窗送出遺漏檢查（v1.89.73，Q1 C／Q2 A／Q3 全部）：
 * 制定／修訂點送出時，依 01／02／03／04 分組列出全部遺漏，
 * 每項帶定位用 targetId，點按可跳到該題、紅框標示；沒填完擋下不給送。
 *
 * 口徑與 submitReviewForm（文件頁／指標頁）同一組檢核，不重寫新口徑、
 * 不新增必填欄位：01 維持現行必填（制定編號＋名稱、廢止理由；
 * 負責單位不強制；指標編號由草稿衍生不列入）、02 共用
 * proposalChecklistProgress、03 共用 expertPicksValid／
 * resolveExpertAssigneeDefaults 的候選名單核對、04 非廢止至少 1 個檔案。
 * 廢止共用同一元件，檢核口徑不變（廢止理由＋確認事項，無專家、附件可空）。
 */
import { proposalChecklistProgress } from "./reviewFormWizard";
import type {
  ProposalChecklistMissing,
  PublicSignatureState,
  ReviewFormCheckItem,
} from "./reviewFormWizard";
import type {
  ExpertPick,
  ReviewFormChecklistItemState,
  ReviewFormSignatureState,
} from "./reviewCases";
import type { OrgUserInput } from "./orgStructure";

export type ProposalMissingSection = "01" | "02" | "03" | "04";

export interface ProposalMissingItem {
  id: string;
  section: ProposalMissingSection;
  sectionTitle: string;
  text: string;
  /** Modal 內定位用 DOM id。 */
  targetId: string;
}

export const PROPOSAL_MISSING_SECTION_TITLES: Record<ProposalMissingSection, string> = {
  "01": "01 基本資料",
  "02": "02 審核表確認事項",
  "03": "03 專家審查",
  "04": "04 送審附件",
};

export type ProposalSubmitKind = "制定" | "修訂" | "廢止" | "審閱";

export function buildProposalMissingList(args: {
  kind: ProposalSubmitKind;
  /** 制定時編號是否為必填（文件：是；指標：編號由草稿衍生，不列入）。 */
  codeRequired: boolean;
  codeLabel: string;
  nameLabel: string;
  createCode: string;
  createName: string;
  /** 01 區主文（修訂說明／廢止理由／制定說明／審閱說明）。 */
  main: string;
  items: ReviewFormCheckItem[];
  checklist: ReviewFormChecklistItemState[];
  formSignatures: ReviewFormSignatureState[];
  publicSignatureNeeded: boolean;
  publicSignature: PublicSignatureState | null;
  experts: ExpertPick[];
  expertResults: { result: "通過" | "需修改"; note: string }[];
  filesCount: number;
  /** 逐格專家候選名單（有給時才核對「不在候選名單」）。 */
  candidatesByPick?: OrgUserInput[][];
}): { items: ProposalMissingItem[]; complete: boolean } {
  const {
    kind,
    codeRequired,
    codeLabel,
    nameLabel,
    createCode,
    createName,
    main,
    items,
    checklist,
    formSignatures,
    publicSignatureNeeded,
    publicSignature,
    experts,
    expertResults,
    filesCount,
    candidatesByPick,
  } = args;
  const list: ProposalMissingItem[] = [];
  const push = (
    id: string,
    section: ProposalMissingSection,
    text: string,
    targetId: string,
  ) => {
    list.push({ id, section, sectionTitle: PROPOSAL_MISSING_SECTION_TITLES[section], text, targetId });
  };

  // 01 基本資料：制定編號＋名稱、廢止理由；其餘選填不列入。
  if (kind === "制定") {
    if (codeRequired && !createCode.trim()) {
      push("01-code", "01", `${codeLabel}尚未填寫`, "proposal-01-code");
    }
    if (!createName.trim()) {
      push("01-name", "01", `${nameLabel}尚未填寫`, "proposal-01-name");
    }
  }
  if (kind === "廢止" && !main.trim()) {
    push("01-main", "01", "廢止理由尚未填寫", "proposal-01-main");
  }

  // 02 審核表確認事項：逐項列群組＋項目文字（含簽名欄、民眾簽名缺哪一格）。
  // 審閱不顯示確認事項區，不列入。
  if (kind === "制定" || kind === "修訂" || kind === "廢止") {
    const progress = proposalChecklistProgress({
      items,
      checklist,
      formSignatures,
      publicSignatureNeeded,
      publicSignature,
    });
    for (const unit of progress.missing as ProposalChecklistMissing[]) {
      push(
        `02-${unit.id}`,
        "02",
        unit.kind === "public" ? unit.text : `${unit.group}：${unit.text}`,
        unit.targetId,
      );
    }
  }

  // 03 專家審查：廢止無專家區，不列入。
  if (kind !== "廢止") {
    const expertKey = (pick: ExpertPick): string =>
      pick.source === "internal"
        ? `id:${pick.staffId.trim()}`
        : `name:${pick.expert.name.trim()}`;
    for (let index = 0; index < experts.length; index++) {
      const pick = experts[index];
      if (!pick) continue;
      const label = `專家 ${index + 1}`;
      const targetId = `proposal-expert-${index + 1}`;
      const role = (pick.role ?? "").trim();
      if (!role) {
        push(`03-expert-${index + 1}-role`, "03", `${label}：尚未選擇專家角色`, targetId);
        continue;
      }
      if (pick.source === "internal") {
        if (!pick.staffId.trim()) {
          push(`03-expert-${index + 1}-person`, "03", `${label}：尚未選擇系統內人員`, targetId);
        } else if (
          candidatesByPick?.[index] &&
          !candidatesByPick[index]!.some((user) => user.staffId === pick.staffId.trim())
        ) {
          push(
            `03-expert-${index + 1}-candidate`,
            "03",
            `${label}：所選專家不在候選名單（資格不符或已停用）`,
            targetId,
          );
        }
      } else if (!pick.expert.name.trim()) {
        push(`03-expert-${index + 1}-person`, "03", `${label}：尚未填寫院外專家姓名`, targetId);
      }
      if (
        index === 1 &&
        expertKey(pick) !== "" &&
        expertKey(pick) !== "id:" &&
        expertKey(pick) !== "name:" &&
        experts[0] &&
        expertKey(pick) === expertKey(experts[0]!)
      ) {
        push(`03-expert-2-duplicate`, "03", "專家 2：與專家 1 重複，請選不同的人", targetId);
      }
      if (pick.source === "external" && expertResults[index]?.result === "需修改") {
        push(
          `03-expert-${index + 1}-blocked`,
          "03",
          `${label}：院外專家意見為「需修改」，請先修正內容`,
          targetId,
        );
      }
    }
  }

  // 04 送審附件：非廢止至少 1 個檔案；廢止可空，不列入。
  if (kind !== "廢止" && filesCount === 0) {
    push("04-files", "04", "送審附件尚未附上，至少需要 1 個檔案", "proposal-section-04");
  }

  return { items: list, complete: list.length === 0 };
}
