using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LifeMaintenance.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class HouseholdLogins : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "awaiting_invite",
                table: "profiles",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<Guid>(
                name: "login_user_id",
                table: "profiles",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "account_members",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    auth_user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    email = table.Column<string>(type: "character varying(320)", maxLength: 320, nullable: false),
                    profile_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    joined_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_account_members", x => x.id);
                    table.ForeignKey(
                        name: "fk_account_members_accounts_account_id",
                        column: x => x.account_id,
                        principalTable: "accounts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "household_invites",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    account_id = table.Column<Guid>(type: "uuid", nullable: false),
                    token_hash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    profile_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: true),
                    created_by_profile_id = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    expires_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    used_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    used_by_auth_user_id = table.Column<Guid>(type: "uuid", nullable: true),
                    cancelled_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_household_invites", x => x.id);
                    table.ForeignKey(
                        name: "fk_household_invites_accounts_account_id",
                        column: x => x.account_id,
                        principalTable: "accounts",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_account_members_account_id_auth_user_id",
                table: "account_members",
                columns: new[] { "account_id", "auth_user_id" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_account_members_auth_user_id",
                table: "account_members",
                column: "auth_user_id");

            migrationBuilder.CreateIndex(
                name: "ix_household_invites_account_id",
                table: "household_invites",
                column: "account_id");

            migrationBuilder.CreateIndex(
                name: "ix_household_invites_token_hash",
                table: "household_invites",
                column: "token_hash",
                unique: true);

            // Like every table: closed to Supabase's Data API, open only to the API's own connection.
            migrationBuilder.Sql("ALTER TABLE account_members ENABLE ROW LEVEL SECURITY;");
            migrationBuilder.Sql("ALTER TABLE household_invites ENABLE ROW LEVEL SECURITY;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "account_members");

            migrationBuilder.DropTable(
                name: "household_invites");

            migrationBuilder.DropColumn(
                name: "awaiting_invite",
                table: "profiles");

            migrationBuilder.DropColumn(
                name: "login_user_id",
                table: "profiles");
        }
    }
}
