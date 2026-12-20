"use client";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

export function exportToExcel(sheetName: string, filename: string, rows: Record<string, unknown>[]) {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: "No records yet" }]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export function exportToPDF(title: string, subtitle: string, headers: string[], bodyRows: (string | number)[][], filename: string) {
  const doc = new jsPDF({ orientation: "landscape" });
  doc.setFillColor(20, 54, 36);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(`DHARTI — ${title}`, 14, 12);
  doc.setFontSize(9);
  doc.setTextColor(190, 242, 100);
  doc.text(`${subtitle} | Generated: ${new Date().toLocaleString("en-IN")} | GST ₹0 (Exempt — Agri Machinery Hire)`, 14, 19);

  autoTable(doc, {
    startY: 30,
    head: [headers],
    body: bodyRows.length ? bodyRows : [["No records available"]],
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [29, 86, 55], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 248, 243] },
  });

  doc.save(`${filename}.pdf`);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function exportFarmerInvoicePdf(inv: any) {
  const itemDesc = inv.job_code
    ? `${inv.equipment_name || inv.asset_code || "Machinery"} (${inv.job_code})`
    : inv.tool_name
      ? `${inv.tool_name} (${inv.rental_code || "Tool"})`
      : "Agri Equipment Rental";

  const rows: (string | number)[][] = [
    [
      inv.invoice_no,
      itemDesc,
      `${inv.quantity} ${inv.billing_basis || ""}`.trim(),
      inv.actual_hours != null ? `${inv.actual_hours} hrs (stuck excl: ${inv.stuck_hours || 0} hrs)` : "—",
      inv.area_covered_acres != null ? `${inv.area_covered_acres} ac` : "—",
      `Rs. ${Number(inv.unit_rate || 0).toLocaleString("en-IN")}`,
      "Rs. 0 (Exempt)",
      `Rs. ${Number(inv.total_amount || 0).toLocaleString("en-IN")}`,
      `Rs. ${Number(inv.paid_amount || 0).toLocaleString("en-IN")}`,
      `Rs. ${Number(inv.balance_amount || 0).toLocaleString("en-IN")}`,
    ],
  ];

  exportToPDF(
    `Farmer Invoice ${inv.invoice_no}`,
    `Farmer: ${inv.farmer_name || ""} (${inv.farmer_code || ""}) | Village: ${inv.village_name || ""} | Status: ${inv.status}`,
    ["Invoice #", "Equipment / Tool", "Billed Qty", "Work / Stuck Hrs", "Area", "Rate", "GST", "Total", "Paid", "Balance"],
    rows,
    `DHARTI-Invoice-${inv.invoice_no}`
  );
}
