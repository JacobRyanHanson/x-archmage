package mage.server.managers;

import mage.server.ArchmageFeeds;

public interface ManagerFactory {
    ChatManager chatManager();

    DraftManager draftManager();

    GameManager gameManager();

    GamesRoomManager gamesRoomManager();

    MailClient mailClient();

    MailClient mailgunClient();

    ReplayManager replayManager();

    SessionManager sessionManager();

    TableManager tableManager();

    UserManager userManager();

    ConfigSettings configSettings();

    ThreadExecutor threadExecutor();

    TournamentManager tournamentManager();

    /** Archmage: lobby change notifications for the clients that ask for them */
    ArchmageFeeds archmageFeeds();
}
