/// The step lists that Moja firma's app bar opens.
library;

import 'package:ksiegowosc_app/api.dart';
import 'package:ksiegowosc_app/site_app.dart';
import 'package:ksiegowosc_app/ui/steps_screen.dart';
import 'package:material_ui/material_ui.dart';

/// Moja firma's app bar: the year-end list and the move to your own firm
/// account.
List<Widget> firmSteps(Api api, VoidCallback onSignedOut) => [
  Builder(
    builder: (context) => IconButton(
      tooltip: 'Koniec roku',
      icon: const Icon(Icons.event_available),
      onPressed: () =>
          openSteps(context, api, '/api/year-end', 'Koniec roku', onSignedOut),
    ),
  ),
  // The move to another bank is not part of the browser build.
  if (!siteApp)
    Builder(
      builder: (context) => IconButton(
        tooltip: 'Zmiana konta firmowego',
        icon: const Icon(Icons.account_balance),
        onPressed: () => openSteps(
          context,
          api,
          '/api/bank-switch',
          'Zmiana konta firmowego',
          onSignedOut,
        ),
      ),
    ),
];
