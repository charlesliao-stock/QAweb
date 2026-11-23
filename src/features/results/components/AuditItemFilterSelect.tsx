/**
 * 審查項目分開統計切換（2026-11-23）：「全部／各審查項目」下拉選單。
 * 選「全部」顯示一條總曲線（各項目疊加合併）；選某一項目顯示該項目一條曲線。
 * 曲線圖、詳細資料、矩陣格皆依此篩選。未開「審查項目」時不顯示。
 */
export function AuditItemFilterSelect({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  /** 審查項目題目名稱（缺值＝「審查項目」） */
  label?: string;
}) {
  if (options.length === 0) return null;
  const title = (label ?? "").trim() || "審查項目";
  return (
    <label className="audit-item-filter" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span>{title}：</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${title}分開統計切換`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
