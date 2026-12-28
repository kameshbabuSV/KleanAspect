using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class PhonePerHousehold : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_push_devices_endpoint",
                table: "push_devices");

            migrationBuilder.AddColumn<Guid>(
                name: "auth_user_id",
                table: "push_devices",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_push_devices_account_id_endpoint",
                table: "push_devices",
                columns: new[] { "account_id", "endpoint" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_push_devices_endpoint",
                table: "push_devices",
                column: "endpoint");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_push_devices_account_id_endpoint",
                table: "push_devices");

            migrationBuilder.DropIndex(
                name: "ix_push_devices_endpoint",
                table: "push_devices");

            migrationBuilder.DropColumn(
                name: "auth_user_id",
                table: "push_devices");

            migrationBuilder.CreateIndex(
                name: "ix_push_devices_endpoint",
                table: "push_devices",
                column: "endpoint",
                unique: true);
        }
    }
}
