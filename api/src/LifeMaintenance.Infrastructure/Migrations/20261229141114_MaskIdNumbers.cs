using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <summary>
    /// Passports and ID cards keep only the last 4 letters or digits of their number (as
    /// HouseholdDocument.SafeNumber does for new ones). Can't be undone: the full numbers are gone.
    /// </summary>
    public partial class MaskIdNumbers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE documents
                SET number = NULLIF(right(regexp_replace(number, '[^[:alnum:]]', '', 'g'), 4), '')
                WHERE kind IN ('passport', 'id-card') AND number IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Nothing to restore.
        }
    }
}
