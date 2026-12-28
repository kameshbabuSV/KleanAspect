using System.Net;
using LifeMaintenance.Core.Entities;
using LifeMaintenance.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace LifeMaintenance.Api.Reminders;

/// <summary>
/// Tells a profile's owner straight away that "Forgot PIN" replaced their PIN. Everyone on a login
/// knows its password, so a reset by someone else is possible; this lets the owner notice and choose
/// a new PIN. Goes to the phones that profile turned notifications on from, and to its email if set.
/// Never fails the reset: a missed alert is logged and the PIN is still changed.
/// </summary>
public class PinResetAlert(AppDbContext db, IPushSender push, IEmailSender email, ILogger<PinResetAlert> log)
{
    public async Task SendAsync(Profile profile, CancellationToken ct)
    {
        try
        {
            var message = new PushMessage(
                "Your PIN was reset",
                $"The PIN of {profile.Name}'s profile was just changed with Forgot PIN. If that wasn't you, open KleanAspect and choose a new one.",
                "/",
                "pin-reset");

            if (push.Configured)
            {
                var devices = await db.PushDevices.Where(d => d.ProfileId == profile.Id).ToListAsync(ct);
                foreach (var d in devices)
                    if (await push.SendAsync(d, message, ct) == PushOutcome.Gone) db.PushDevices.Remove(d);
                await db.SaveChangesAsync(ct);
            }

            if (email.Configured && !string.IsNullOrWhiteSpace(profile.Email))
            {
                var name = WebUtility.HtmlEncode(profile.Name);
                await email.SendAsync(profile.Email, new EmailMessage(
                    "Your KleanAspect PIN was reset",
                    $"<p>The PIN of <strong>{name}</strong>'s profile was just changed with “Forgot PIN”.</p><p>If that was you, there's nothing to do. If it wasn't, open KleanAspect, pick your profile, tap “Forgot PIN?” and choose a new PIN.</p>",
                    $"The PIN of {profile.Name}'s profile was just changed with \"Forgot PIN\".\n\nIf that was you, there's nothing to do. If it wasn't, open KleanAspect, pick your profile, tap \"Forgot PIN?\" and choose a new PIN."), ct);
            }
        }
        catch (Exception e)
        {
            log.LogWarning(e, "Couldn't send the PIN reset alert for profile {Profile}", profile.Id);
        }
    }
}
