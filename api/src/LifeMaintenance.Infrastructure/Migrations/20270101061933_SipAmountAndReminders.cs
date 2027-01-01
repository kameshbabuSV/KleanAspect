using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class SipAmountAndReminders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "amount_changes",
                table: "savings_goals",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<int[]>(
                name: "reminder_days_before",
                table: "savings_goals",
                type: "integer[]",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "step_up",
                table: "savings_goals",
                type: "jsonb",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "amount_changes",
                table: "savings_goals");

            migrationBuilder.DropColumn(
                name: "reminder_days_before",
                table: "savings_goals");

            migrationBuilder.DropColumn(
                name: "step_up",
                table: "savings_goals");
        }
    }
}
