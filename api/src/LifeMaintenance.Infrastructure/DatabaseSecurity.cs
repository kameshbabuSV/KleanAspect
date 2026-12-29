using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Infrastructure;

/// <summary>
/// Keeps every table out of reach of Supabase's public Data API. Row-level security with no policies means the
/// anon and authenticated roles can read nothing; the API's own database role owns the tables and is not limited
/// by it. Run at start-up after the migrations, so a table added later can never be left open by mistake.
/// </summary>
public static class DatabaseSecurity
{
    /// <summary>Turns row-level security on for every table in the public schema that doesn't have it. Returns the tables it changed.</summary>
    public static async Task<List<string>> EnableRowLevelSecurityAsync(AppDbContext db, CancellationToken ct = default)
    {
        if (!db.Database.IsNpgsql()) return [];
        var open = await db.Database
            .SqlQueryRaw<string>("SELECT tablename AS \"Value\" FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY tablename")
            .ToListAsync(ct);
        foreach (var table in open)
        {
            // The name comes from pg_tables, quoted as an identifier: nothing typed by a user reaches this.
            var quoted = "\"" + table.Replace("\"", "\"\"") + "\"";
#pragma warning disable EF1002
            await db.Database.ExecuteSqlRawAsync($"ALTER TABLE public.{quoted} ENABLE ROW LEVEL SECURITY", ct);
#pragma warning restore EF1002
        }
        return open;
    }
}
