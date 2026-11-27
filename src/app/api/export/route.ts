import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("transactions")
    .select("tx_date, direction, tx_type, amount, merchant_name, description, reference_number, notes, categories(name), accounts(name)")
    .eq("user_id", user.id)
    .order("tx_date", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const header = [
    "Date",
    "Direction",
    "Type",
    "Amount (INR)",
    "Category",
    "Account",
    "Merchant",
    "Description",
    "Reference",
    "Notes",
  ];

  const escapeCsv = (v: unknown) => {
    const s = String(v ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    header.join(","),
    ...(data ?? []).map((row) =>
      [
        row.tx_date,
        row.direction,
        row.tx_type,
        row.amount,
        (row.categories as { name?: string } | null)?.name ?? "Uncategorised",
        (row.accounts as { name?: string } | null)?.name ?? "",
        row.merchant_name ?? "",
        row.description,
        row.reference_number ?? "",
        row.notes ?? "",
      ]
        .map(escapeCsv)
        .join(",")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="chelav-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
