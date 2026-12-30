using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class RemainingV2 : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "for_dependent_id",
                table: "subscriptions",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "salary_day",
                table: "profiles",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "from_pot",
                table: "payments",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "upi_transaction_id",
                table: "fuel_logs",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "for_dependent_id",
                table: "documents",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "for_dependent_id",
                table: "custom_reminders",
                type: "character varying(2000)",
                maxLength: 2000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "repeat",
                table: "custom_reminders",
                type: "text",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "pot_entries",
                columns: table => new
                {
                    id = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    kind = table.Column<string>(type: "text", nullable: false),
                    amount = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    date = table.Column<DateOnly>(type: "date", nullable: false),
                    user_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    note = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    created_by_user_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_pot_entries", x => new { x.account_id, x.id });
                    table.ForeignKey(
                        name: "fk_pot_entries_accounts_account_id",
                        column: x => x.account_id,
                        principalTable: "accounts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_pot_entries_account_id_date",
                table: "pot_entries",
                columns: new[] { "account_id", "date" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "pot_entries");

            migrationBuilder.DropColumn(
                name: "for_dependent_id",
                table: "subscriptions");

            migrationBuilder.DropColumn(
                name: "salary_day",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "from_pot",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "upi_transaction_id",
                table: "fuel_logs");

            migrationBuilder.DropColumn(
                name: "for_dependent_id",
                table: "documents");

            migrationBuilder.DropColumn(
                name: "for_dependent_id",
                table: "custom_reminders");

            migrationBuilder.DropColumn(
                name: "repeat",
                table: "custom_reminders");
        }
    }
}
