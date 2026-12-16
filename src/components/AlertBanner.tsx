import { useId, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { ChevronRight, Close, InfoOutlined, WarningAmberRounded, WarningRounded } from '@mui/icons-material';
import { AlertSeverity, alertTimeRange, WeatherAlert } from '../utils/alerts';
import { cardShadow, dialogBackdrop, dialogSurface } from '../styles/card';
import Theme from '../styles/Theme';

// Every alert wears the theme's dark purple; the icon tells the kinds apart.
// White on it clears WCAG AA (4.5:1) comfortably.
const ALERT_COLORS = { bg: Theme.palette.primary.dark, fg: '#FFFFFF' };

function SeverityIcon({ severity, fontSize }: { severity: AlertSeverity, fontSize: number }) {
  const sx = { fontSize, flexShrink: 0 };
  if (severity === 'Extreme' || severity === 'Severe') return <WarningRounded aria-hidden sx={sx} />;
  if (severity === 'Moderate') return <WarningAmberRounded aria-hidden sx={sx} />;
  return <InfoOutlined aria-hidden sx={sx} />;
}

function AlertDetail({ alert }: { alert: WeatherAlert }) {
  const theme = useTheme();
  const { bg, fg } = ALERT_COLORS;
  const when = alertTimeRange(alert);

  return (
    <Box
      component='article'
      aria-label={alert.event}
      sx={{
        borderRadius: '20px',
        overflow: 'hidden',
        backgroundColor: alpha(theme.palette.common.white, 0.7),
        border: `1px solid ${alpha(theme.palette.common.white, 0.8)}`,
      }}
    >
      <Stack direction='row' alignItems='center' spacing={1.25} sx={{ px: 2, py: 1.25, backgroundColor: bg, color: fg }}>
        <SeverityIcon severity={alert.severity} fontSize={24} />
        <Box sx={{ minWidth: 0 }}>
          <Typography component='h3' variant='subtitle1' sx={{ fontWeight: 700, lineHeight: 1.25 }}>
            {alert.event}
          </Typography>
          {when && <Typography variant='body2' sx={{ lineHeight: 1.3 }}>{when}</Typography>}
        </Box>
      </Stack>

      <Stack spacing={1.25} sx={{ px: 2, py: 1.75 }}>
        {alert.headline && (
          <Typography variant='body2' sx={{ fontWeight: 600 }}>{alert.headline}</Typography>
        )}
        {alert.description.map((p, i) => (
          <Typography key={i} variant='body2'>
            {p.label && <Box component='span' sx={{ fontWeight: 700, color: 'primary.dark' }}>{p.label}: </Box>}
            {p.text}
          </Typography>
        ))}

        {alert.instruction.length > 0 && (
          <Box sx={{ pt: 0.5 }}>
            <Typography component='h4' variant='overline' color='primary.dark' sx={{ fontWeight: 600, letterSpacing: '.1em', lineHeight: 1.6, display: 'block' }}>
              What to do
            </Typography>
            <Stack spacing={1}>
              {alert.instruction.map((text, i) => <Typography key={i} variant='body2'>{text}</Typography>)}
            </Stack>
          </Box>
        )}

        {alert.senderName && (
          <Typography variant='caption' color='text.secondary'>Issued by {alert.senderName}</Typography>
        )}
      </Stack>
    </Box>
  );
}

interface Props {
  /** Most urgent first, as fetchActiveAlerts returns them. */
  alerts: WeatherAlert[],
}

/**
 * The most urgent active NWS alert for the place, coloured by severity. Shows nothing
 * when there are none. Tapping it opens every alert in full, with what to do.
 */
export default function AlertBanner({ alerts }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const titleId = useId();

  if (alerts.length === 0) return null;

  const top = alerts[0];
  const { bg, fg } = ALERT_COLORS;
  const when = alertTimeRange(top);
  const more = alerts.length - 1;
  const summary = [top.event, when, more > 0 ? `and ${more} more alert${more > 1 ? 's' : ''}` : '']
    .filter(Boolean).join(', ');

  return (
    // Announced when alerts appear for a place, without interrupting
    <Box aria-live='polite' sx={{ alignSelf: 'center', width: '100%', maxWidth: 720 }}>
      <ButtonBase
        onClick={() => setOpen(true)}
        aria-haspopup='dialog'
        aria-label={`Weather alert: ${summary}. Show details`}
        sx={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: { xs: 2, sm: 2.5 },
          py: 1.5,
          textAlign: 'left',
          borderRadius: '24px',
          backgroundColor: bg,
          color: fg,
          border: `1px solid ${alpha(theme.palette.common.white, 0.4)}`,
          boxShadow: cardShadow(theme),
          transition: theme.transitions.create(['transform', 'box-shadow']),
          '&:hover': { transform: 'translateY(-1px)' },
          '&.Mui-focusVisible': { outline: `3px solid ${theme.palette.primary.dark}`, outlineOffset: '3px' },
        }}
      >
        <SeverityIcon severity={top.severity} fontSize={30} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component='p' variant='subtitle1' sx={{ fontWeight: 700, lineHeight: 1.25 }}>
            {top.event}
          </Typography>
          {when && <Typography component='p' variant='body2' sx={{ lineHeight: 1.3, opacity: 0.92 }}>{when}</Typography>}
        </Box>
        {more > 0 && (
          <Box
            component='span'
            sx={{
              flexShrink: 0,
              px: 1.25,
              py: 0.25,
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              backgroundColor: alpha(fg, 0.16),
            }}
          >
            +{more} more
          </Box>
        )}
        <ChevronRight aria-hidden sx={{ flexShrink: 0 }} />
      </ButtonBase>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        aria-labelledby={titleId}
        fullWidth
        maxWidth='sm'
        scroll='paper'
        PaperProps={{
          elevation: 0,
          sx: {
            ...dialogSurface(theme),
            m: { xs: 2, sm: 4 },
            width: { xs: 'calc(100% - 32px)', sm: 'calc(100% - 64px)' },
            maxHeight: { xs: 'calc(100% - 32px)', sm: 'calc(100% - 64px)' },
          },
        }}
        slotProps={{ backdrop: { sx: dialogBackdrop(theme) } }}
      >
        <DialogTitle id={titleId} sx={{ px: 7, pt: 2.5, pb: 1, textAlign: 'center' }}>
          <Typography component='span' variant='h5' sx={{ fontWeight: 600, lineHeight: 1.2, display: 'block' }}>
            {alerts.length > 1 ? `${alerts.length} Weather Alerts` : 'Weather Alert'}
          </Typography>
          <Typography component='span' variant='subtitle2' color='primary.dark' sx={{ display: 'block', mt: 0.25 }}>
            From the National Weather Service
          </Typography>
        </DialogTitle>

        <IconButton
          aria-label='Close'
          onClick={() => setOpen(false)}
          sx={{ position: 'absolute', top: 12, right: 12, color: 'primary.dark' }}
        >
          <Close />
        </IconButton>

        <DialogContent sx={{ px: { xs: 2, sm: 3 } }}>
          <Stack spacing={2}>
            {alerts.map(a => <AlertDetail key={a.id} alert={a} />)}
          </Stack>
        </DialogContent>

        <DialogActions sx={{ px: { xs: 2, sm: 3 }, pb: 2.5, pt: 1 }}>
          <Button
            onClick={() => setOpen(false)}
            variant='contained'
            disableElevation
            sx={{ borderRadius: 999, px: 3, width: { xs: '100%', sm: 'auto' } }}
          >
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
